import { toOptionalTimerMs, toPositiveInteger } from "../internal/Numbers";
import { scheduleTimer } from "../internal/timers.ts";
import { Duration } from "../Types/Duration.ts";
import { Aborted } from "./Aborted.ts";
import { Deferred } from "./Deferred.ts";
import { Result } from "./Result.ts";
import type { Task } from "./Task.ts";

declare const _poolBrand: unique symbol;

/**
 * A pool that creates expensive items once and hands them out for exclusive use, instead of
 * opening one per call.
 *
 * `acquire` grants a lease: an idle item if one exists, a new item while the pool is under
 * `maxSize`, otherwise a FIFO-waiting promise. `lease.release()` returns the item for reuse;
 * `lease.release({ broken: true })` destroys it instead, so a connection that errored mid-use
 * is never handed to the next caller. Idle items are evicted after `idleTimeout`, items are
 * destroyed after `maxLifetime` even when healthy, and `close()` waits for in-flight leases
 * before destroying everything.
 *
 * @example
 * ```ts
 * const pool = Pool.make<DbError, DbClient>({
 *   acquire: Task.Result.tryCatch((signal) => openDb(config, signal), { onError: (e) => new DbError(e) }),
 *   destroy: (client) => Task.tryCatch(() => client.close(), { onError: () => {} }),
 *   maxSize: 10,
 *   idleTimeout: Duration.seconds(30),
 * });
 *
 * const outcome = await pool.acquire();
 * if (Result.is.ok(outcome)) {
 *   const query = await Deferred.to.Promise(runQuery(outcome.value.item, sql));
 *   await Deferred.to.Promise(outcome.value.release({ broken: Result.is.err(query) }));
 * }
 * ```
 */
export type Pool<E, A> = { readonly kind: "Pool"; } & {
	readonly [_poolBrand]: { readonly _error: () => E; readonly _value: () => A; };

	/**
	 * Checks an item out for exclusive use.
	 *
	 * Settles with a lease, or with `Pool.Timeout` when `acquireTimeout` elapses while waiting,
	 * `Pool.Closed` after `close()`, or `Aborted` when the caller's signal is already aborted or
	 * aborts while waiting. Bounding a single item creation's runtime is the job of
	 * `Task.Result.timeout` around the `acquire` task.
	 *
	 * @see {@link Pool.Lease.release} to return or discard the item.
	 */
	readonly acquire: (
		options?: { readonly signal?: AbortSignal; },
	) => Deferred<Result<E | Pool.Timeout | Pool.Closed | Aborted, Pool.Lease<A>>>;

	/**
	 * Stops granting leases, waits for in-flight leases to return, destroys every remaining
	 * item, and settles. Queued waiters settle with `Pool.Closed`.
	 *
	 * Check items out with `acquire` before closing.
	 */
	readonly close: () => Deferred<void>;

	/**
	 * Returns the current lifecycle state.
	 *
	 * @see {@link Pool | Pool.subscribe} to react to changes instead of reading them.
	 */
	readonly state: () => Pool.State;

	/**
	 * Observes state transitions. Listeners must not throw.
	 *
	 * @see {@link Pool | Pool.state} to read the current state without subscribing.
	 *
	 * @param listener - The callback invoked with each new state.
	 */
	readonly subscribe: (listener: (state: Pool.State) => void) => () => void;
};

export namespace Pool {
	/**
	 * Engine configuration. `destroy` is infallible by contract: expected close failures are
	 * handled inside the destroy task, and the pool never exposes a destroy error.
	 */
	export type Options<E, A> = {
		/** The item factory, run when the pool is under `maxSize` and no idle item exists. */
		readonly acquire: Task.Result<E, A>;
		/** Infallible; expected close failures are handled inside. */
		readonly destroy: (item: A) => Task<unknown>;
		/** How many items may exist at once. A positive integer; other values clamp to one. */
		readonly maxSize: number;
		/**
		 * Destroys items idle beyond this duration. Negative values, `NaN`, and `-Infinity` clamp
		 * to zero and evict immediately; `Infinity` disables idle eviction.
		 */
		readonly idleTimeout?: Duration;
		/**
		 * Destroys items returned after this lifetime, even when healthy. Negative values, `NaN`,
		 * and `-Infinity` clamp to zero and expire items immediately; `Infinity` disables expiry.
		 */
		readonly maxLifetime?: Duration;
		/**
		 * How long a queued caller waits before settling with `Pool.Timeout`. Negative values,
		 * `NaN`, and `-Infinity` clamp to zero and time out queued callers immediately;
		 * `Infinity` disables the timeout.
		 */
		readonly acquireTimeout?: Duration;
	};

	/** The caller waited longer than `acquireTimeout` for a lease. */
	export type Timeout = { readonly kind: "PoolTimeout"; };

	/**
	 * The pool was closed: settled to queued waiters as an error, and reported by `state()` as
	 * the terminal state.
	 */
	export type Closed = { readonly kind: "PoolClosed"; };

	/**
	 * An exclusive checkout of one pool item. The lease is opaque outside `item` and `release`.
	 */
	export type Lease<A> = {
		readonly item: A;
		/**
		 * Returns the item to the idle set for reuse, or destroys it when `broken` is set — a
		 * connection that errored mid-use is never handed to the next caller. An item returned
		 * after `maxLifetime` is destroyed too, even when healthy. Settles once the item is back
		 * in the pool or its destroy task has settled. Releasing a lease more than once is a
		 * no-op: later calls settle immediately without touching pool state.
		 */
		readonly release: (options?: { readonly broken?: boolean; }) => Deferred<void>;
	};

	/**
	 * The pool has no items and no waiters.
	 */
	export type Idle = { readonly kind: "PoolIdle"; };

	/**
	 * The pool is operating: items exist or callers are waiting.
	 */
	export type Active = { readonly kind: "PoolActive"; } & {
		readonly available: number;
		readonly inUse: number;
		readonly waiting: number;
	};

	/** Pool lifecycle: `Idle`, `Active` (with lease counts), or `Closed`. */
	export type State = Idle | Active | Closed;
}

type ItemHandle<A> = { readonly item: A; readonly createdAt: number; idleTimer: (() => void) | undefined; };

type Waiter<E, A> = {
	readonly resolve: (result: Result<E | Pool.Timeout | Pool.Closed | Aborted, Pool.Lease<A>>) => void;
	readonly signal: AbortSignal | undefined;
	abortListener: (() => void) | undefined;
	timeoutTimer: (() => void) | undefined;
	settled: boolean;
};

let _poolClosed: Pool.Closed | undefined;
let _poolTimeout: Pool.Timeout | undefined;
const poolClosed = (): Pool.Closed => (_poolClosed ??= Object.freeze({ kind: "PoolClosed" }));
const poolTimeout = (): Pool.Timeout => (_poolTimeout ??= Object.freeze({ kind: "PoolTimeout" }));

const makePool = <E = never, A = never>(options: Pool.Options<E, A>): Pool<E, A> => {
	const maxSize = toPositiveInteger(options.maxSize) ?? 1;
	const destroyTask = options.destroy;
	const idleTimeoutMs = toOptionalTimerMs(
		options.idleTimeout === undefined ? undefined : Duration.to.milliseconds(options.idleTimeout),
	);
	const maxLifetimeMs = toOptionalTimerMs(
		options.maxLifetime === undefined ? undefined : Duration.to.milliseconds(options.maxLifetime),
	);
	const acquireTimeoutMs = toOptionalTimerMs(
		options.acquireTimeout === undefined ? undefined : Duration.to.milliseconds(options.acquireTimeout),
	);

	let isClosed = false;
	let inUse = 0;
	let creating = 0;
	const idle: Array<ItemHandle<A>> = [];
	const waiters: Array<Waiter<E, A>> = [];
	const creatingWaiters: Array<Waiter<E, A>> = [];
	const subscribers = new Set<(state: Pool.State) => void>();
	const destroyTasks = new Set<Promise<unknown>>();
	const creationTasks = new Set<Promise<void>>();
	// An item still consumes its slot until its destroy task settles.
	const hasCapacity = (): boolean => idle.length + inUse + creating + destroyTasks.size < maxSize;
	const drainWaiters = new Set<() => void>();
	let notifyVersion = 0;
	let closePromise: Promise<void> | undefined;

	// `destroy` maps an item to a task definition; run it and settle when the destroy settles.
	// Track the destruction before invoking the task: a destroy body that calls close()
	// synchronously must be seen by that close's drain, or close would settle early.
	const runDestroy = (item: A): Promise<unknown> => {
		let settle!: (value: unknown) => void;
		const completion = new Promise<unknown>((resolve) => {
			settle = resolve;
		});
		destroyTasks.add(completion);
		const task = Deferred.to.Promise(destroyTask(item)());
		void Promise.allSettled([task]).then(([result]) => {
			destroyTasks.delete(completion);
			settle(result);
			// oxlint-disable-next-line no-use-before-define -- destruction can unblock a queued acquisition
			fill();
			return undefined;
		});
		return completion;
	};

	const snapshot = (): Pool.State => {
		if (isClosed) {
			return poolClosed();
		}
		if (idle.length === 0 && inUse === 0 && creating === 0 && waiters.length === 0) {
			return { kind: "PoolIdle" };
		}
		return { kind: "PoolActive", available: idle.length, inUse, waiting: waiters.length };
	};

	const notify = (): void => {
		if (subscribers.size === 0) {
			return;
		}
		const version = ++notifyVersion;
		const current = snapshot();
		for (const listener of Array.from(subscribers)) {
			if (version !== notifyVersion) {
				return;
			}
			if (!subscribers.has(listener)) {
				continue;
			}
			listener(current);
		}
	};

	const notifyDrained = (): void => {
		if (inUse !== 0 || drainWaiters.size === 0) {
			return;
		}
		const drained = [...drainWaiters];
		drainWaiters.clear();
		for (const resolve of drained) {
			resolve();
		}
	};

	const clearIdleTimer = (handle: ItemHandle<A>): void => {
		if (handle.idleTimer !== undefined) {
			handle.idleTimer();
			handle.idleTimer = undefined;
		}
	};

	const isExpired = (handle: ItemHandle<A>): boolean =>
		maxLifetimeMs !== undefined && Date.now() - handle.createdAt >= maxLifetimeMs;

	const removeWaiter = (waiter: Waiter<E, A>): void => {
		const idx = waiters.indexOf(waiter);
		if (idx !== -1) {
			waiters.splice(idx, 1);
		}
		if (waiter.timeoutTimer !== undefined) {
			waiter.timeoutTimer();
			waiter.timeoutTimer = undefined;
		}
		if (waiter.signal !== undefined && waiter.abortListener !== undefined) {
			waiter.signal.removeEventListener("abort", waiter.abortListener);
			waiter.abortListener = undefined;
		}
	};

	const settleWaiter = (
		waiter: Waiter<E, A>,
		result: Result<E | Pool.Timeout | Pool.Closed | Aborted, Pool.Lease<A>>,
	): void => {
		waiter.settled = true;
		removeWaiter(waiter);
		const creatingIdx = creatingWaiters.indexOf(waiter);
		if (creatingIdx !== -1) {
			creatingWaiters.splice(creatingIdx, 1);
		}
		waiter.resolve(result);
		notify();
	};

	// Grant and handoff recurse into each other; function declarations hoist, so the pair can
	// reference each other without a use-before-define violation.
	function grantLease(handle: ItemHandle<A>, waiter: Waiter<E, A>): void {
		clearIdleTimer(handle);
		inUse++;
		let released = false;
		settleWaiter(
			waiter,
			Result.make.ok({
				item: handle.item,
				release: (releaseOptions) => {
					if (released) {
						return Deferred.from.Promise(Promise.resolve());
					}
					released = true;
					return Deferred.from.Promise((() => {
						inUse--;
						const broken = releaseOptions?.broken === true;
						const expired = maxLifetimeMs !== undefined && Date.now() - handle.createdAt >= maxLifetimeMs;
						if (broken || isClosed || expired) {
							// The item leaves the pool for good; the notification lets a pending close()
							// see the drain and a queued waiter receive a fresh creation.
							const destruction = runDestroy(handle.item);
							notifyDrained();
							return destruction.then(() => {
								notify();
								return undefined;
							});
						}
						idle.push(handle);
						// oxlint-disable-next-line no-use-before-define -- defined below; timers are armed only after the lease is out
						armIdleEviction(handle);
						notifyDrained();
						notify();
						// oxlint-disable-next-line no-use-before-define -- mutual recursion with grantLease
						fill();
						return Promise.resolve();
					})());
				},
			}),
		);
	}

	// Serves waiters when a slot frees up: hands off an idle item first, then creates fresh items
	// for the rest. A failed creation or a destroyed (broken/expired) item must still serve the queue.
	function fill(): void {
		if (isClosed) {
			return;
		}
		while (idle.length > 0 && waiters.length > 0) {
			const waiter = waiters[0] as Waiter<E, A>;
			const handle = idle.shift() as ItemHandle<A>;
			clearIdleTimer(handle);
			grantLease(handle, waiter);
		}
		// oxlint-disable-next-line no-unmodified-loop-condition -- notify() can close the pool re-entrantly
		while (!isClosed && waiters.length > 0 && hasCapacity()) {
			const waiter = waiters.shift() as Waiter<E, A>;
			removeWaiter(waiter);
			// oxlint-disable-next-line no-use-before-define -- defined below; waiters are produced by acquire()
			startCreation(waiter);
		}
	}

	const armIdleEviction = (handle: ItemHandle<A>): void => {
		if (idleTimeoutMs === undefined) {
			return;
		}
		handle.idleTimer = scheduleTimer(idleTimeoutMs, () => {
			handle.idleTimer = undefined;
			// The timer only survives while the item is idle — grantLease and destroyAll clear it
			// on checkout and close — so the handle is still in the idle set here.
			const idx = idle.indexOf(handle);
			idle.splice(idx, 1);
			void runDestroy(handle.item);
			notify();
			fill();
		});
	};

	function startCreation(waiter: Waiter<E, A>): void {
		creating++;
		creatingWaiters.push(waiter);
		let settleTracked!: () => void;
		const tracked = new Promise<void>((resolve) => {
			settleTracked = resolve;
		});
		creationTasks.add(tracked);
		const waiterSignal = waiter.signal;
		if (waiterSignal !== undefined) {
			waiter.abortListener = () => {
				settleWaiter(waiter, Result.make.err(Aborted.make(waiterSignal.reason)));
			};
			waiterSignal.addEventListener("abort", waiter.abortListener, { once: true });
		}
		const creation = Deferred.to.Promise(options.acquire(waiter.signal)).then(async (created) => {
			creating--;
			if (waiter.signal !== undefined && waiter.abortListener !== undefined) {
				waiter.signal.removeEventListener("abort", waiter.abortListener);
				waiter.abortListener = undefined;
			}
			const creatingIdx = creatingWaiters.indexOf(waiter);
			if (creatingIdx !== -1) {
				creatingWaiters.splice(creatingIdx, 1);
			}
			if (isClosed) {
				if (Result.is.ok(created)) {
					await runDestroy(created.value);
				}
				notify();
				return;
			}
			if (waiter.settled) {
				if (Result.is.ok(created)) {
					void runDestroy(created.value);
				}
				notify();
				fill();
				return;
			}
			if (Result.is.err(created)) {
				notify();
				settleWaiter(waiter, Result.make.err(created.error));
				fill();
				return;
			}
			grantLease({ item: created.value, createdAt: Date.now(), idleTimer: undefined }, waiter);
		});
		notify();
		void Promise.allSettled([creation]).then(() => {
			creationTasks.delete(tracked);
			settleTracked();
		});
	}

	const enqueueWaiter = (waiter: Waiter<E, A>): void => {
		waiters.push(waiter);
		if (acquireTimeoutMs !== undefined) {
			waiter.timeoutTimer = scheduleTimer(acquireTimeoutMs, () => {
				settleWaiter(waiter, Result.make.err(poolTimeout()));
			});
		}
		if (waiter.signal !== undefined) {
			// A signal that is already aborted never reaches the queue: acquire() rejects it before
			// enqueueing, so the listener here only observes an abort during the wait.
			waiter.abortListener = () => {
				settleWaiter(waiter, Result.make.err(Aborted.make(waiter.signal!.reason)));
			};
			waiter.signal.addEventListener("abort", waiter.abortListener, { once: true });
		}
		notify();
	};

	const acquire = (
		callerOptions?: { readonly signal?: AbortSignal; },
	): Deferred<Result<E | Pool.Timeout | Pool.Closed | Aborted, Pool.Lease<A>>> =>
		Deferred.from.Promise(new Promise<Result<E | Pool.Timeout | Pool.Closed | Aborted, Pool.Lease<A>>>((resolve) => {
			const signal = callerOptions?.signal;
			if (isClosed) {
				resolve(Result.make.err(poolClosed()));
				return;
			}
			if (signal?.aborted) {
				resolve(Result.make.err(Aborted.make(signal.reason)));
				return;
			}

			const waiter: Waiter<E, A> = { resolve, signal, abortListener: undefined, timeoutTimer: undefined, settled: false };

			if (waiters.length === 0) {
				while (idle.length > 0) {
					const idleHandle = idle.shift() as ItemHandle<A>;
					clearIdleTimer(idleHandle);
					if (isExpired(idleHandle)) {
						void runDestroy(idleHandle.item);
						// A synchronous close() from the destroy body closes the pool before this
						// caller is registered anywhere; settle it here instead of starting a
						// creation the closed pool would never settle.
						if (isClosed) {
							resolve(Result.make.err(poolClosed()));
							return;
						}
						// Destruction is a user callback and can abort this caller's signal before
						// checkout resumes; recheck before reusing, enqueueing or creating.
						if (signal?.aborted) {
							resolve(Result.make.err(Aborted.make(signal.reason)));
							return;
						}
						continue;
					}
					grantLease(idleHandle, waiter);
					return;
				}

				if (hasCapacity()) {
					// Reserve the slot before the asynchronous creation so concurrent callers cannot
					// oversubscribe `maxSize`. The waiter is tracked separately from the queue: it
					// waits for its own creation, not for an idle handoff, and `acquireTimeout`
					// bounds queued callers only.
					startCreation(waiter);
					return;
				}
			}

			enqueueWaiter(waiter);
			fill();
		}));

	const subscribe = (listener: (state: Pool.State) => void): () => void => {
		subscribers.add(listener);
		return () => {
			subscribers.delete(listener);
		};
	};

	const closeInternal = async (resolveClose: () => void): Promise<void> => {
		isClosed = true;
		for (const waiter of [...waiters]) {
			settleWaiter(waiter, Result.make.err(poolClosed()));
		}
		for (const waiter of [...creatingWaiters]) {
			settleWaiter(waiter, Result.make.err(poolClosed()));
		}
		notify();

		if (inUse > 0) {
			// In-flight leases are destroyed on release instead of returning to the idle set; the
			// close wait settles when the last release brings `inUse` back to zero.
			await new Promise<void>((resolve) => {
				drainWaiters.add(resolve);
			});
		}

		while (creationTasks.size > 0) {
			await Promise.all(Array.from(creationTasks));
		}

		while (idle.length > 0) {
			const handle = idle.shift() as ItemHandle<A>;
			clearIdleTimer(handle);
			void runDestroy(handle.item);
		}
		notify();

		while (destroyTasks.size > 0) {
			await Promise.all(Array.from(destroyTasks));
		}
		resolveClose();
	};

	const close = (): Deferred<void> => {
		if (closePromise === undefined) {
			let resolveClose!: () => void;
			closePromise = new Promise<void>((resolve) => {
				resolveClose = resolve;
			});
			void closeInternal(resolveClose);
		}
		return Deferred.from.Promise(closePromise);
	};

	return { kind: "Pool", acquire, close, state: () => snapshot(), subscribe } as unknown as Pool<E, A>;
};

export const Pool = {
	/**
	 * Creates a pool around an item factory and an infallible destroy task.
	 *
	 * @see {@link Pool | Pool.acquire} to check an item out.
	 * @see {@link Resource} for a single acquisition bracket with guaranteed LIFO release, when
	 *     the item's lifetime is one operation instead of many checkouts.
	 *
	 * @example
	 * ```ts
	 * const pool = Pool.make<DbError, DbClient>({
	 *   acquire: Task.Result.tryCatch((signal) => openDb(config, signal), { onError: (e) => new DbError(e) }),
	 *   destroy: (client) => Task.tryCatch(() => client.close(), { onError: () => {} }),
	 *   maxSize: 10,
	 * });
	 * ```
	 */
	make: makePool,
};

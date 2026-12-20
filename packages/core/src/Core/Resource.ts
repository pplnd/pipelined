import { Deferred } from "./Deferred.ts";
import { Result } from "./Result.ts";
import { type Task } from "./Task.ts";

declare const _resourceBrand: unique symbol;

/**
 * A Resource encapsulates an async acquisition step paired with a guaranteed cleanup step.
 *
 * Use it whenever external assets must be safely opened and closed — database
 * connections, file descriptors, advisory locks, network sockets, or child processes.
 *
 * The core guarantee: release finalizers always run in reverse (LIFO) acquisition order upon
 * completion or failure of `Resource.use`. If an acquisition step fails midway during multi-resource
 * setup, already-acquired resources are immediately rolled back.
 *
 * Build a Resource with `Resource.make` or `Resource.all`, compose
 * dependencies with `Resource.chain` and `Resource.map`, and run the lifecycle with `Resource.use`.
 *
 * @example
 * ```ts
 * const dbResource = Resource.make(
 *   Task.Result.tryCatch(() => openConnection(config), { onError: (e) => new DbError(e) }),
 *   (conn) => Task.tryCatch(() => conn.close(), { onError: () => {} }),
 * );
 *
 * const result = await Resource.use(dbResource, {
 *   run: (conn: DbClient) => queryUser(conn, userId),
 * });
 * // conn.close() runs after queryUser succeeds or returns an error
 * ```
 */
export type Resource<E, A> = { readonly kind: "Resource"; } & {
	readonly [_resourceBrand]: { readonly _error: () => E; readonly _value: () => A; };
};

const _allocate = Symbol("Resource.allocate");

type Finalizer = (signal?: AbortSignal) => Deferred<unknown>;

type AllocationScope = {
	/** Registers a finalizer; returns a promise only when the scope is already closed. */
	readonly addFinalizer: (finalizer: Finalizer) => void | Promise<void>;
	readonly close: (signal?: AbortSignal) => Promise<void>;
};

type InternalResource<E, A> = Resource<E, A> & {
	readonly [_allocate]: (scope: AllocationScope, signal?: AbortSignal) => Promise<Result<E, A>>;
};

const toInternal = <E, A>(resource: Resource<E, A>): InternalResource<E, A> =>
	resource as unknown as InternalResource<E, A>;

const makeInternalResource = <E, A>(
	allocate: (scope: AllocationScope, signal?: AbortSignal) => Promise<Result<E, A>>,
): Resource<E, A> => ({ kind: "Resource", [_allocate]: allocate }) as unknown as Resource<E, A>;

const makeResource = <E = never, A = never>(
	acquire: Task.Result<E, A>,
	release: (value: A) => Task<unknown>,
): Resource<E, A> =>
	makeInternalResource(async (scope, signal) => {
		const acquired = await Deferred.to.Promise(acquire(signal));
		if (Result.is.ok(acquired)) {
			const { value } = acquired;
			const late = scope.addFinalizer((sig) => release(value)(sig));
			if (late !== undefined) {
				await late;
			}
		}
		return acquired;
	});

const _scopeBrand = Symbol("Resource.scope");
const _scopeState = Symbol("Resource.scopeState");

type ScopeState = AllocationScope & {
	queue: Promise<unknown>;
	readonly mark: () => number;
	readonly rollback: (mark: number, signal?: AbortSignal) => Promise<void>;
};

type InternalScope = Resource.Scope & {
	readonly [_scopeState]: ScopeState;
	dispose: (options?: { readonly signal?: AbortSignal; }) => Deferred<void>;
	[Symbol.asyncDispose]: () => Promise<void>;
};

const toInternalScope = (scope: Resource.Scope): InternalScope => scope as unknown as InternalScope;

const disposeScope = (state: ScopeState, options?: { readonly signal?: AbortSignal; }): Deferred<void> =>
	Deferred.from.Promise(state.close(options?.signal));

// A release callback that throws must not stall the scope: the remaining finalizers still run
// and the thrown value surfaces as an uncaught exception from a microtask.
const rethrowAsync = (error: unknown): void => {
	queueMicrotask(() => {
		throw error;
	});
};

const makeScope = (): Resource.Scope => {
	const finalizers: Finalizer[] = [];
	let closed = false;
	let closeSignal: AbortSignal | undefined;
	let closePromise: Promise<void> | undefined;
	let tail: Promise<void> = Promise.resolve();
	const queue: Array<
		{ readonly run: () => Promise<void>; readonly resolve: () => void; readonly markDone: () => void; }
	> = [];
	let processing = false;

	const waitTail = async (): Promise<void> => {
		while (true) {
			const current = tail;
			await current;
			if (current === tail) {
				return;
			}
		}
	};

	const startNext = (): void => {
		if (processing || queue.length === 0) {
			return;
		}
		processing = true;
		const next = queue.shift() as (typeof queue)[number];
		const settle = (): void => {
			processing = false;
			next.resolve();
			next.markDone();
			startNext();
		};
		// Every step `run` is an async function, so a synchronous throw from a release callback
		// arrives here as a rejection. Settle the step and keep the queue draining, then surface
		// the failure as an uncaught exception from a microtask.
		void next.run().then(() => settle(), (error: unknown) => {
			settle();
			rethrowAsync(error);
		});
	};

	const enqueue = (run: () => Promise<void>): Promise<void> => {
		let resolveOutcome!: () => void;
		const outcome = new Promise<void>((resolve) => {
			resolveOutcome = resolve;
		});
		let markDone!: () => void;
		const done = new Promise<void>((resolve) => {
			markDone = resolve;
		});
		tail = done;
		queue.push({ run, resolve: resolveOutcome, markDone });
		startNext();
		return outcome;
	};

	const chainRelease = (finalizer: Finalizer, signal?: AbortSignal): Promise<void> =>
		enqueue(async () => {
			await Deferred.to.Promise(finalizer(signal));
		});

	const close = (signal?: AbortSignal): Promise<void> => {
		// Concurrent disposal calls share one completion.
		if (closePromise === undefined) {
			closed = true;
			closeSignal = signal;
			closePromise = (async () => {
				// Disposal waits for every acquisition already admitted to this scope, including its
				// rollback: a parent must stay alive until the children that depend on it have
				// finished acquiring and releasing. An acquisition that never settles therefore
				// delays shutdown indefinitely — there is no timeout and no forced release.
				// oxlint-disable-next-line no-use-before-define -- assigned before close can run
				await state.queue;
				// Whatever is still held is released in reverse acquisition order, exactly once. A
				// finalizer registered while disposal waited already joined the release chain and is
				// not in this stack, so nothing is released twice.
				// Reserve the queue slot before a finalizer can re-enter; `waitTail` then covers any
				// release a finalizer registers while the drain is running.
				void enqueue(async () => {
					while (finalizers.length > 0) {
						const finalizer = finalizers.pop() as Finalizer;
						try {
							await Deferred.to.Promise(finalizer(signal));
						} catch (error) {
							// Every remaining finalizer still runs; the throw is surfaced from a
							// microtask so it never stalls the drain or rejects `dispose`.
							rethrowAsync(error);
						}
					}
				});
				await waitTail();
			})();
		}
		return closePromise;
	};

	const state: ScopeState = {
		addFinalizer: (finalizer) => {
			if (closed) {
				// Late registration: disposal raced an in-flight acquisition (e.g. StrictMode's
				// mount → unmount → remount). The finalizer joins the disposal chain, so it is
				// sequenced after the earlier releases and carries the disposal signal; the
				// returned promise lets the acquisition wait for its own release.
				return chainRelease(finalizer, closeSignal);
			}
			finalizers.push(finalizer);
		},
		close,
		queue: Promise.resolve(),
		mark: () => finalizers.length,
		rollback: async (mark, signal) => {
			// Disposal waits for this acquisition — and therefore for this rollback — before it
			// drains, so a rollback is never interrupted and never releases twice.
			while (finalizers.length > mark) {
				const finalizer = finalizers.pop() as Finalizer;
				await chainRelease(finalizer, signal);
			}
		},
	};
	// Methods are attached as member assignments rather than object-literal members: v8's
	// block coverage fails to attribute arrows created inside cast-built computed-key
	// literals, which would leave them permanently "uncovered" despite being exercised by
	// the protocol tests.
	const scope = {
		kind: "ResourceScope",
		[_scopeBrand]: { _scope: true },
		[_scopeState]: state,
	} as unknown as InternalScope;
	scope.dispose = (options?: { readonly signal?: AbortSignal; }) => disposeScope(state, options);
	// Node 18.0 to 18.17 ship no Symbol.asyncDispose. A compiled `using` then looks up the registered
	// symbol, so the method is stored under whichever of the two exists.
	Reflect.set(
		scope,
		Symbol.asyncDispose ?? Symbol.for("Symbol.asyncDispose"),
		() => Deferred.to.Promise(disposeScope(state)),
	);
	return scope;
};

const acquireResource = <E, A>(
	resource: Resource<E, A>,
	scope: Resource.Scope,
	options?: { readonly signal?: AbortSignal; },
): Deferred<Result<E, A>> => {
	const state = toInternalScope(scope)[_scopeState];
	// Acquisitions into one scope serialize FIFO: concurrent allocations would make "reverse
	// acquisition order" ill-defined, so LIFO is a guarantee rather than a convention. The
	// queued body never rejects, so a failing acquisition never blocks later ones.
	const run: Promise<Result<E, A>> = state.queue.then(async () => {
		const checkpoint = state.mark();
		const acquired = await toInternal(resource)[_allocate](state, options?.signal);
		if (Result.is.err(acquired)) {
			// A composite acquisition that fails midway must not leave earlier acquisitions held
			// in a long-lived scope: roll them back in reverse order before settling Err.
			await state.rollback(checkpoint, options?.signal);
		}
		return acquired;
	});
	state.queue = run;
	return Deferred.from.Promise(run);
};

const use = <E1 = never, A = never, E2 = never, B = never>(
	resource: Resource<E1, A>,
	options: { readonly run: (value: A) => Task.Result<E2, B>; readonly signal?: AbortSignal; },
): Deferred<Result<E1 | E2, B>> =>
	Deferred.from.Promise((async () => {
		const { signal } = options;
		const scope = makeScope();
		const state = toInternalScope(scope)[_scopeState];
		const acquired = await toInternal(resource)[_allocate](state, signal);
		const outcome = Result.is.err(acquired) ? acquired : await Deferred.to.Promise(options.run(acquired.value)(signal));
		await state.close(signal);
		return outcome;
	})());

const map = <A, B>(transform: (value: A) => B) => <E = never>(resource: Resource<E, A>): Resource<E, B> =>
	makeInternalResource(async (scope, signal) => {
		const acquired = await toInternal(resource)[_allocate](scope, signal);
		return Result.is.err(acquired) ? acquired : Result.make.ok(transform(acquired.value));
	});

const chain =
	<A, E2, B>(transform: (value: A) => Resource<E2, B>) =>
	<E1 = never>(resource: Resource<E1, A>): Resource<E1 | E2, B> =>
		makeInternalResource<E1 | E2, B>(async (scope, signal) => {
			const acquired = await toInternal(resource)[_allocate](scope, signal);
			return Result.is.err(acquired) ? acquired : toInternal(transform(acquired.value))[_allocate](scope, signal);
		});

const combine = <E1, A, E2, B>(
	resourceA: Resource<E1, A>,
	resourceB: Resource<E2, B>,
): Resource<E1 | E2, readonly [A, B]> =>
	makeInternalResource<E1 | E2, readonly [A, B]>(async (scope, signal) => {
		const acquiredA = await toInternal(resourceA)[_allocate](scope, signal);
		if (Result.is.err(acquiredA)) { return acquiredA; }
		const acquiredB = await toInternal(resourceB)[_allocate](scope, signal);
		if (Result.is.err(acquiredB)) { return acquiredB; }
		return Result.make.ok([acquiredA.value, acquiredB.value] as const);
	});

const all = <const R>(
	resources:
		& R
		& ((0 extends 1 & R ? true : false) extends true ? R
			: R extends unknown ? R extends readonly unknown[] ? (R[number] extends Resource<unknown, unknown> ? R : never)
				: R extends object ? ({
						[MemberKey in keyof R]-?: (0 extends 1 & R[MemberKey] ? true : false) extends true ? true
							: ({} extends Pick<R, MemberKey> ? true
								: false) extends true ? ([Exclude<R[MemberKey], undefined>] extends [never] ? true
									: false)
							: (R[MemberKey] extends Resource<unknown, unknown> ? true : false);
					}[keyof R] extends true ? R : never)
				: never
			: never),
): Resource<
	(R extends readonly unknown[]
		? (R[number] extends infer ResourceItem
			? ResourceItem extends Resource<infer ResourceErrorPayload, unknown> ? ResourceErrorPayload : never
			: never)
		: R extends object
			? (R[keyof R & (string | number)] extends infer ResourceItem
				? ResourceItem extends Resource<infer ResourceErrorPayload, unknown> ? ResourceErrorPayload : never
				: never)
		: never),
	(R extends readonly unknown[]
		? {
			readonly [ValueKey in keyof R]:
				(R[ValueKey] extends infer ResourceItem
					? ResourceItem extends Resource<unknown, infer ResourceValuePayload> ? ResourceValuePayload : never
					: never);
		}
		: {
			readonly [ValueKey in keyof R as ValueKey extends symbol ? never : ValueKey]:
				(R[ValueKey] extends infer ResourceItem
					? ResourceItem extends Resource<unknown, infer ResourceValuePayload> ? ResourceValuePayload : never
					: never);
		})
> => {
	type AllResource = ReturnType<typeof all<R>>;
	type AllError = AllResource extends Resource<infer Err, unknown> ? Err : never;
	type AllValue = AllResource extends Resource<unknown, infer Val> ? Val : never;
	return makeInternalResource<AllError, AllValue>(async (scope, signal) => {
		if (Array.isArray(resources)) {
			const results = new Array<unknown>(resources.length);
			for (let i = 0; i < resources.length; i++) {
				const acquired = await toInternal(resources[i] as Resource<unknown, unknown>)[_allocate](scope, signal);
				if (Result.is.err(acquired)) { return acquired as Result<AllError, AllValue>; }
				results[i] = acquired.value;
			}
			return Result.make.ok(results) as unknown as Result<AllError, AllValue>;
		}

		const record = resources as Readonly<Record<string, Resource<unknown, unknown>>>;
		const keys = Object.keys(record);
		const results: Record<string, unknown> = {};
		for (let i = 0; i < keys.length; i++) {
			const key = keys[i];
			const acquired = await toInternal(record[key])[_allocate](scope, signal);
			if (Result.is.err(acquired)) { return acquired as Result<AllError, AllValue>; }
			results[key] = acquired.value;
		}
		return Result.make.ok(results) as Result<AllError, AllValue>;
	});
};

export namespace Resource {
	/**
	 * A batch finalizer stack for long-lived consumers — components, servers, test harnesses,
	 * workers — that must acquire resources once, hold them across an arbitrary lifetime, and
	 * release them together. Disposal runs every acquired resource's release finalizer in
	 * reverse (LIFO) acquisition order.
	 *
	 * The scope is opaque: state lives on an internal symbol and never appears in the public
	 * surface. Build one with `Resource.Scope.make`; acquire into it with `Resource.acquire`.
	 *
	 * **Disposal waits for admitted acquisitions.** Disposal serializes behind every acquisition
	 * already admitted to the scope, including its rollback, so a parent is never released before
	 * the children that depend on it have finished acquiring and releasing. Concurrent `dispose`
	 * calls share one completion.
	 *
	 * **Shutdown can be delayed indefinitely.** An acquisition that never settles keeps disposal
	 * pending for as long as it runs. There is no timeout and no forced release: resource lifetime
	 * correctness takes priority over shutdown speed. Pass a `signal` to `dispose` or to
	 * `Resource.acquire` so unresponsive work can be cancelled by its own contract.
	 *
	 * @example
	 * ```ts
	 * await using scope = Resource.Scope.make();
	 * const conn = await Deferred.to.Promise(Resource.acquire(dbResource, scope));
	 * // everything acquired into the scope is released LIFO at block exit
	 * ```
	 */
	export type Scope = { readonly kind: "ResourceScope"; } & {
		/**
		 * Releases all acquired resources in reverse (LIFO) acquisition order. Idempotent —
		 * each finalizer runs exactly once, like `Deferred` settles once. Concurrent calls share
		 * one completion.
		 *
		 * Disposal waits for every acquisition already admitted to the scope, including its
		 * rollback, so a parent outlives the children that depend on it. An acquisition that never
		 * settles delays disposal indefinitely — there is no timeout and no forced release.
		 *
		 * Release callbacks must not throw. A release callback that throws synchronously does not
		 * stall the scope: every remaining finalizer still runs in LIFO order, the scope ends
		 * closed and drained, and the thrown value is rethrown from a microtask so it surfaces as
		 * an uncaught exception. `dispose` still resolves void. A release deferred that rejects
		 * cannot be observed and leaves the returned deferred pending.
		 */
		readonly dispose: (options?: { readonly signal?: AbortSignal; }) => Deferred<void>;
		/**
		 * TC39 async-disposal protocol: `await using scope = Resource.Scope.make()` releases
		 * everything at block exit.
		 */
		readonly [Symbol.asyncDispose]: () => PromiseLike<void>;
		readonly [_scopeBrand]: { readonly _scope: true; };
	};
}

export const Resource = {
	/**
	 * Creates a Resource from an acquire operation that may fail and a release finalizer.
	 *
	 * Release callbacks must not throw. A release callback that throws synchronously does not
	 * stall the scope: every remaining finalizer still runs in LIFO order and the thrown value is
	 * rethrown from a microtask, surfacing as an uncaught exception. A release deferred that
	 * rejects cannot be observed and leaves the caller pending.
	 *
	 * Convert an infallible acquisition with `Task.Result.from.Task` before passing it here.
	 * @example
	 * ```ts
	 * const fileResource = Resource.make(
	 *   Task.Result.tryCatch(() => fs.promises.open("data.csv", "r"), { onError: toFileError }),
	 *   (handle) => Task.tryCatch(() => handle.close(), { onError: () => {} }),
	 * );
	 * ```
	 */
	make: makeResource,

	/**
	 * Acquires the resource, runs the supplied work, then releases it.
	 *
	 * Successfully acquired resources are released in reverse order when acquisition or work
	 * returns an error. If acquisition returns an error, work and its release are skipped.
	 * `run` must not throw: a synchronous throw skips release and leaves the caller unsettled.
	 * Release tasks and callbacks must not throw or reject. A release callback that throws
	 * synchronously does not stall the scope: the remaining finalizers still run in LIFO order
	 * and the thrown value is rethrown from a microtask, surfacing as an uncaught exception. A
	 * work or release task whose deferred rejects cannot be observed and leaves the caller
	 * pending.
	 *
	 * The `run` callback's parameter is inferred from the resource's acquired value type.
	 *
	 * @example
	 * ```ts
	 * const rows = await Resource.use(dbResource, {
	 *   run: (conn: DbClient) => runQuery(conn, "SELECT * FROM users"),
	 * });
	 * // conn is closed whether the query succeeds or returns an error
	 * ```
	 */
	use,

	/**
	 * Transforms the value of an acquired resource while retaining guaranteed cleanup of the original asset.
	 *
	 * `transform` must not throw. A synchronous throw from `transform` rejects the containing
	 * promise, so the scope never reaches its releases. Release callbacks must not throw: a
	 * release callback that throws synchronously does not stall the scope — every remaining
	 * finalizer still runs in LIFO order and the thrown value is rethrown from a microtask,
	 * surfacing as an uncaught exception. A release deferred that rejects cannot be observed and
	 * leaves the caller pending.
	 *
	 * @see {@link Resource.chain} for sequencing dependent resource acquisitions.
	 * @example
	 * ```ts
	 * const clientResource = pipe(
	 *   connectCluster(clusterConfig),
	 *   Resource.map((cluster) => cluster.getClient("analytics")),
	 * );
	 * ```
	 */
	map,

	/**
	 * Sequentially acquires a second resource that depends on the value of the first.
	 *
	 * If acquiring the second resource returns an error, `Resource.use` releases the first resource before returning
	 * the error. When `Resource.use` completes, both resources are released in reverse (LIFO) order: the second is
	 * released before the first.
	 *
	 * @see {@link Resource.map} for transforming acquired values without opening a new resource.
	 * @example
	 * ```ts
	 * const dbWithLock = pipe(
	 *   connectPostgres(dbConfig),
	 *   Resource.chain((db) =>
	 *     pipe(
	 *       acquireAdvisoryLock(db, "migrations"),
	 *       Resource.map((lock) => ({ db, lock })),
	 *     ),
	 *   ),
	 * );
	 * ```
	 */
	chain,

	/**
	 * Acquires two resources in sequence and presents them as a tuple.
	 *
	 * Resources are released in reverse order: the second is released before the first.
	 * If the second resource fails to acquire, the first is released before
	 * `Resource.use` returns the error.
	 *
	 * @see {@link Resource.all} for acquiring arbitrary tuples or named records of resources.
	 * @example
	 * ```ts
	 * const combined = Resource.combine(dbResource, cacheResource);
	 *
	 * const result = await Resource.use(combined, {
	 *   run: ([conn, cache]: readonly [DbClient, CacheClient]) => lookupWithFallback(conn, cache, userId),
	 * });
	 * ```
	 */
	combine,

	/**
	 * Sequentially acquires an array/tuple or named record of resources.
	 * Supply every declared field. For conditional acquisition choose between complete groups.
	 * Records use Object.keys order, so symbol keys are ignored.
	 *
	 * All resources are released in strict reverse (LIFO) order upon completion.
	 * If the K-th resource fails to acquire, all already-acquired resources (K-1 ... 0)
	 * are released in reverse order before `Resource.use` returns the error.
	 *
	 * @see {@link Resource.combine} for binary resource pairing.
	 * @example
	 * ```ts
	 * // Tuple acquisition:
	 * const infraTuple = Resource.all([dbResource, redisResource, lockResource]);
	 *
	 * // Named record acquisition:
	 * const appInfra = Resource.all({
	 *   db: connectDb(dbConfig),
	 *   redis: connectRedis(redisConfig),
	 *   s3: createTempBucket(s3Config),
	 * });
	 *
	 * const result = await Resource.use(appInfra, {
	 *   run: ({ db, redis, s3 }: AppInfra) => runMigration(db, redis, s3),
	 * });
	 * ```
	 */
	all,

	/**
	 * Long-lived acquisition primitives. A scope is a batch finalizer stack: acquire into it
	 * with `Resource.acquire`, release everything in reverse (LIFO) acquisition order on
	 * disposal. Build with `Resource.Scope.make` when a consumer must hold resources across
	 * an arbitrary lifetime — a component, a server, a test harness — where the
	 * `Resource.use` bracket's single-callback lifetime does not fit.
	 *
	 * @see {@link Resource.use} for the single-resource bracket with a fixed lifetime.
	 * @example
	 * ```ts
	 * const scope = Resource.Scope.make();
	 * const conn = await Deferred.to.Promise(Resource.acquire(dbResource, scope));
	 * const bucket = await Deferred.to.Promise(Resource.acquire(s3Resource, scope));
	 * // ... hold both for as long as needed ...
	 * await Deferred.to.Promise(scope.dispose());
	 * // released LIFO: bucket first, then conn
	 * ```
	 */
	Scope: { make: makeScope },

	/**
	 * Acquires the resource into the scope. Settles with the resource's own acquisition
	 * result — the same error channel, no new variants. The release finalizer is registered
	 * on success and runs at scope disposal in reverse (LIFO) acquisition order.
	 *
	 * Release callbacks must not throw. A release callback that throws synchronously does not
	 * stall the scope or its queue: every remaining finalizer still runs in LIFO order — during
	 * disposal, composite rollback, or a late registration after disposal began — and the thrown
	 * value is rethrown from a microtask so it surfaces as an uncaught exception. The
	 * acquisition settles with its own result, including when a composite acquisition fails and
	 * its rollback hits a throwing release. A release deferred that rejects cannot be observed
	 * and leaves the caller pending.
	 *
	 * Acquisitions into one scope serialize FIFO, so LIFO order is a guarantee. If the scope is
	 * disposed while an acquisition is still in flight, disposal waits for that acquisition to
	 * settle and for its rollback to finish before releasing anything — a parent is never
	 * released before the children that depend on it. An acquisition that never settles therefore
	 * delays disposal indefinitely; there is no timeout and no forced release.
	 *
	 * @see {@link Resource.use} for the single-resource bracket with a fixed lifetime.
	 * @example
	 * ```ts
	 * const scope = Resource.Scope.make();
	 * const acquired = Resource.acquire(docLock, scope, { signal: controller.signal });
	 * const result = await Deferred.to.Promise(acquired);
	 * Result.matchValue(result, {
	 *   ok: (lock) => holdLock(lock),
	 *   err: (error) => reportLockFailure(error),
	 * });
	 * ```
	 */
	acquire: acquireResource,
};

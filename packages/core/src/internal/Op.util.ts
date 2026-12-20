/**
 * Internal helpers for `Op` — execution utilities and concurrency strategy factories.
 * Not part of the public API.
 */

import { Deferred } from "../Core/Deferred.ts";
import type { Op } from "../Core/Op.ts";
import { Result } from "../Core/Result.ts";
import { Duration } from "../Types/Duration.ts";
import type { RetryPolicy } from "../Types/RetryPolicy.ts";
import type { TimeoutPolicy } from "../Types/TimeoutPolicy.ts";
import { toOptionalTimerMs, toPositiveInteger } from "./Numbers.ts";
import { normalizeBudgetMs, shouldStopRetrying } from "./RetryBudget.ts";
import { MAX_TIMER_MS, scheduleTimer } from "./timers.ts";
import { waitForDelay } from "./waitForDelay.ts";

// ---------------------------------------------------------------------------
// Internal singletons & helpers
// ---------------------------------------------------------------------------

const _abortedNil: Op.Nil = { kind: "OpNil", reason: "aborted" };
const _droppedNil: Op.Nil = { kind: "OpNil", reason: "dropped" };
const _replacedNil: Op.Nil = { kind: "OpNil", reason: "replaced" };
const _evictedNil: Op.Nil = { kind: "OpNil", reason: "evicted" };
const _idle: Op.Idle = { kind: "Idle" };
const _pending: Op.Pending = { kind: "Pending" };
const ok = <A>(value: A): Op.Ok<A> => ({ kind: "OpOk", value });
const err = <E>(error: E): Op.Err<E> => ({ kind: "OpErr", error });

/**
 * Every dropped call settles with the same immutable outcome. `@__PURE__` marks the call as
 * side-effect-free so a bundler can drop it, and the `Deferred` namespace with it, when the
 * package is imported only for other exports.
 */
const droppedDeferred: Deferred<Op.Nil> = /* @__PURE__ */ Deferred.from.Promise(
	/* @__PURE__ */ Promise.resolve(_droppedNil),
);

const toOutcome = <E, A>(result: Result<E, A> | null): Op.Outcome<E, A> =>
	result === null ? _abortedNil : result.kind === "Ok" ? ok(result.value) : err(result.error);

/**
 * Converts the raw task result inside the consumer's continuation. Building the
 * Deferred by composition instead of `then(toOutcome)` keeps the conversion and
 * the caller's settlement in one microtask and skips an intermediate promise.
 */
const mapOutcome = <E, A>(source: Deferred<Result<E, A> | null>): Deferred<Op.Outcome<E, A>> =>
	({
		then: (onSettled: (outcome: Op.Outcome<E, A>) => unknown) => source.then((result) => onSettled(toOutcome(result))),
	}) as unknown as Deferred<Op.Outcome<E, A>>;

const getMs = (duration: Duration): number => Duration.to.milliseconds(duration);

const noop = (): void => {};

/**
 * Schedules `fire` to repeat on the `every` cadence until the returned cancel function runs.
 *
 * Repeat boundaries are absolute positions on the monotonic clock (`start + k * every`):
 * timer jitter never accumulates across cycles, and a finite cadence longer than the
 * platform's single-timer maximum is honored at full length by chaining timers instead of
 * clamping the request. A non-finite, sub-millisecond, zero, or negative `every` schedules
 * no repeat — the initial run is the caller's.
 */
export const schedulePollRepeat = (every: Duration, fire: () => void, stepCap: number = MAX_TIMER_MS): () => void => {
	const total = Math.floor(getMs(every));
	if (!Number.isFinite(total) || total < 1) {
		return noop;
	}
	let timer: ReturnType<typeof setTimeout> | undefined;
	let cancelled = false;
	let boundary = performance.now() + total;
	const tick = (): void => {
		timer = undefined;
		const remaining = boundary - performance.now();
		if (remaining > 0) {
			timer = setTimeout(tick, Math.min(remaining, stepCap));
			return;
		}
		fire();
		if (cancelled) {
			return;
		}
		const now = performance.now();
		do {
			boundary += total;
		} while (boundary <= now);
		timer = setTimeout(tick, Math.min(boundary - now, stepCap));
	};
	timer = setTimeout(tick, Math.min(boundary - performance.now(), stepCap));
	return () => {
		cancelled = true;
		if (timer !== undefined) {
			clearTimeout(timer);
			timer = undefined;
		}
	};
};

const withManagerMeta = <T extends object>(manager: T, id?: string, opId?: string): T => {
	if (id !== undefined) {
		(manager as { id?: string; }).id = id;
	}
	(manager as { [Symbol.toStringTag]?: string; })[Symbol.toStringTag] = `Op.Manager${id ? `(${id})` : ""}${
		opId ? `[${opId}]` : ""
	}`;
	return manager;
};

// ---------------------------------------------------------------------------
// OP_FACTORY private symbol & internal type
// ---------------------------------------------------------------------------

export const OP_FACTORY: unique symbol = Symbol.for("@pplnd/core/Op.factory") as typeof OP_FACTORY;

export type InternalOp<Args extends readonly unknown[] = readonly unknown[], E = unknown, A = unknown> =
	& Op<Args, E, A>
	& { readonly [OP_FACTORY]: (args: Args, signal: AbortSignal) => Deferred<Result<E, A> | null>; };

export const toInternalOp = <Args extends readonly unknown[], E, A>(op: Op<Args, E, A>): InternalOp<Args, E, A> =>
	op as unknown as InternalOp<Args, E, A>;

// ---------------------------------------------------------------------------
// cancellableWait
// ---------------------------------------------------------------------------

/** Waits by the specified duration. Resolves early if the signal fires (non-blocking abort). */
export const cancellableWait = (duration: Duration, signal: AbortSignal): Promise<void> => {
	const rawMs = getMs(duration);
	if (rawMs <= 0) {
		return Promise.resolve();
	}
	return waitForDelay(rawMs, signal);
};

// ---------------------------------------------------------------------------
// runWithRetry
// ---------------------------------------------------------------------------

/**
 * Runs the factory with retry logic. Calls `onRetrying` before each retry delay.
 * Stops on Ok, Nil (null), abort, exhausted attempts, an exhausted budget, or a non-finite delay.
 */
export const runWithRetry = <Args extends readonly unknown[], E, A>(
	op: Op<Args, E, A>,
	args: Args,
	signal: AbortSignal,
	policy: RetryPolicy<E>,
	onRetrying: (state: Op.Retrying<E>) => void,
): Promise<Result<E, A> | null> => {
	const rawAttempts = policy.attempts;
	const attempts = toPositiveInteger(rawAttempts) ?? 1;
	const { when: shouldRetry, onRetry } = policy;
	const startedAt = Date.now();
	const budgetMs = normalizeBudgetMs(policy);

	const attempt = async (left: number): Promise<Result<E, A> | null> => {
		const result = await Deferred.to.Promise(toInternalOp(op)[OP_FACTORY](args, signal));
		if (result === null || signal.aborted) { return null; }
		if (result.kind === "Ok") { return result; }
		if (!Number.isFinite(left) || left <= 1) { return result; }
		if (shouldRetry !== undefined) {
			if (!shouldRetry(result.error)) { return result; }
			// The predicate is a caller callback: it can abort or reset the manager synchronously.
			if (signal.aborted) { return null; }
		}
		const attemptNumber = attempts - left + 1;
		const delayDuration = policy.getDelay(attemptNumber);
		const ms = getMs(delayDuration);
		if (shouldStopRetrying(startedAt, ms, budgetMs)) { return result; }
		if (signal.aborted) { return null; }
		onRetrying({
			kind: "Retrying",
			attempt: attemptNumber,
			lastError: result.error,
			nextRetryIn: ms > 0 ? delayDuration : Duration.milliseconds(0),
		});
		// A subscriber observing Retrying can also abort or reset the manager synchronously.
		if (signal.aborted) { return null; }
		onRetry?.({ attempt: attemptNumber, error: result.error, delay: delayDuration });
		if (signal.aborted) { return null; }
		if (ms > 0) {
			await cancellableWait(delayDuration, signal);
		}
		if (signal.aborted) { return null; }
		return attempt(left - 1);
	};

	return attempt(attempts);
};

// ---------------------------------------------------------------------------
// execute
// ---------------------------------------------------------------------------

/**
 * Executes the op (with optional retry), racing against an optional timeout deadline.
 * The timeout wraps the entire retry sequence — one deadline for all attempts.
 * If the deadline fires, it aborts the `controller` and returns `Err(onTimeout())`.
 * A null result from the factory (signal aborted) becomes `_abortedNil`.
 */
export const execute = <Args extends readonly unknown[], E, A>(
	op: Op<Args, E, A>,
	args: Args,
	controller: AbortController,
	retryOptions?: RetryPolicy<E>,
	timeoutOptions?: TimeoutPolicy<any>,
	onRetrying?: (state: Op.Retrying<E>) => void,
): Deferred<Op.Outcome<E, A>> => {
	const { signal } = controller;

	const source: Deferred<Result<E, A> | null> = retryOptions !== undefined && onRetrying !== undefined
		? Deferred.from.Promise(runWithRetry(op, args, signal, retryOptions, onRetrying))
		: toInternalOp(op)[OP_FACTORY](args, signal);
	const outcomeDeferred = mapOutcome(source);

	if (timeoutOptions === undefined || signal.aborted) { return outcomeDeferred; }
	const timeoutMs = toOptionalTimerMs(getMs(timeoutOptions.duration));
	if (timeoutMs === undefined) { return outcomeDeferred; }

	// Only the deadline path needs a promise to race the timer against.
	const runPromise: Promise<Op.Outcome<E, A>> = Deferred.to.Promise(outcomeDeferred);

	let cancelTimer: (() => void) | undefined;
	const onAbort = () => {
		cancelTimer?.();
		cancelTimer = undefined;
	};
	signal.addEventListener("abort", onAbort, { once: true });

	return Deferred.from.Promise(Promise.race([
		runPromise.then((outcome) => {
			signal.removeEventListener("abort", onAbort);
			cancelTimer?.();
			cancelTimer = undefined;
			return outcome;
		}),
		new Promise<Op.Outcome<E, A>>((resolve) => {
			cancelTimer = scheduleTimer(timeoutMs, () => {
				signal.removeEventListener("abort", onAbort);
				cancelTimer = undefined;
				controller.abort();
				resolve(err(timeoutOptions.onTimeout()));
			});
		}),
	]));
};

// ---------------------------------------------------------------------------
// Strategy factories
// ---------------------------------------------------------------------------

export const makeRestartable = <Args extends readonly unknown[], E, A>(
	op: Op<Args, E, A>,
	minInterval?: Duration,
	retryOptions?: RetryPolicy<E>,
	timeoutOptions?: TimeoutPolicy<any>,
	id?: string,
): Op.Manager<Args, E, A, Op.State<E, A>> => {
	let currentState: Op.State<E, A> = _idle;
	let currentController: AbortController | undefined;
	let currentResolve: ((o: Op.Outcome<E, A>) => void) | undefined;

	let lastStartTime = 0;
	const subscribers = new Set<(state: Op.State<E, A>) => void>();

	let emitVersion = 0;
	const emit = (state: Op.State<E, A>): void => {
		const version = ++emitVersion;
		currentState = state;
		for (const cb of [...subscribers]) {
			// A subscriber may re-enter and transition the manager; the nested emit already
			// delivered the newer state, so skip the stale pass and any removed listener.
			if (version !== emitVersion) { return; }
			if (!subscribers.has(cb)) { continue; }
			cb(state);
		}
	};

	const run = (...args: Args): Deferred<Op.Outcome<E, A>> =>
		Deferred.from.Promise(new Promise<Op.Outcome<E, A>>((resolve) => {
			// Reserve this run first. An abort listener can synchronously replace it again.
			const previous = currentController;
			const prev = currentResolve;
			const controller = new AbortController();
			currentController = controller;
			currentResolve = resolve;
			prev?.(_replacedNil);
			previous?.abort();
			if (currentController !== controller) { return; }

			const startExecution = (): void => {
				if (currentController !== controller || controller.signal.aborted) { return; }
				// Only the minInterval gate reads the start timestamp.
				if (minInterval !== undefined) { lastStartTime = Date.now(); }
				emit(_pending);
				if (currentController !== controller || controller.signal.aborted) { return; }

				// Passing emit directly is safe: superseding or aborting calls controller.abort(),
				// causing runWithRetry to exit early before onRetrying is ever invoked.
				const onRetrying = retryOptions ? emit : undefined;

				execute(op, args, controller, retryOptions, timeoutOptions, onRetrying).then((outcome) => {
					if (currentController !== controller) { return; // superseded — already resolved by next run()
					 }
					const r = currentResolve;
					currentResolve = undefined;
					currentController = undefined;
					r?.(outcome);
					emit(outcome);
				});
			};

			const gap = minInterval !== undefined ? Math.max(0, getMs(minInterval) - (Date.now() - lastStartTime)) : 0;

			if (gap > 0) {
				void cancellableWait(Duration.milliseconds(gap), controller.signal).then(startExecution);
			} else {
				startExecution();
			}
		}));

	const cancel = (reset: boolean): void => {
		const controller = currentController;
		const resolve = currentResolve;
		currentController = undefined;
		currentResolve = undefined;
		resolve?.(_abortedNil);
		if (reset) { emit(_idle); }
		else if (controller) { emit(_abortedNil); }
		controller?.abort();
	};

	return withManagerMeta(
		{
			get state() {
				return currentState;
			},
			run,
			abort: () => cancel(false),
			subscribe: (cb) => {
				subscribers.add(cb);
				if (currentState.kind !== "Idle") {
					cb(currentState);
				}
				return () => subscribers.delete(cb);
			},
			reset: () => cancel(true),
			poll: ({ every }: { every: Duration; }) => (...args: Args) => {
				void run(...args);
				return schedulePollRepeat(every, () => void run(...args));
			},
		},
		id,
		op.id,
	);
};

export const makeExclusive = <Args extends readonly unknown[], E, A>(
	op: Op<Args, E, A>,
	cooldown?: Duration,
	retryOptions?: RetryPolicy<E>,
	timeoutOptions?: TimeoutPolicy<any>,
	id?: string,
): Op.Manager<Args, E, A, Op.State<E, A>> => {
	let currentState: Op.State<E, A> = _idle;
	let currentController: AbortController | undefined;
	let currentResolve: ((o: Op.Outcome<E, A>) => void) | undefined;
	let cooldownTimer: (() => void) | undefined;
	const subscribers = new Set<(state: Op.State<E, A>) => void>();

	let emitVersion = 0;
	const emit = (state: Op.State<E, A>): void => {
		const version = ++emitVersion;
		currentState = state;
		for (const cb of [...subscribers]) {
			// A subscriber may re-enter and transition the manager; the nested emit already
			// delivered the newer state, so skip the stale pass and any removed listener.
			if (version !== emitVersion) { return; }
			if (!subscribers.has(cb)) { continue; }
			cb(state);
		}
	};

	const run = (...args: Args): Deferred<Op.Outcome<E, A>> => {
		if (currentController !== undefined || cooldownTimer !== undefined) {
			// In-flight or in cooldown — drop this call immediately.
			return droppedDeferred;
		}
		return Deferred.from.Promise(new Promise<Op.Outcome<E, A>>((resolve) => {
			currentResolve = resolve;
			currentController = new AbortController();
			const controller = currentController;
			emit(_pending);
			if (currentController !== controller || controller.signal.aborted) { return; }

			// Passing emit directly is safe: exclusive drops overlapping runs, and abort()
			// calls controller.abort(), causing runWithRetry to exit before onRetrying fires.
			const onRetrying = retryOptions ? emit : undefined;

			execute(op, args, controller, retryOptions, timeoutOptions, onRetrying).then((outcome) => {
				if (currentController !== controller) { return; }
				const r = currentResolve;
				currentResolve = undefined;
				currentController = undefined;
				r?.(outcome);

				if (cooldown !== undefined) {
					const rawCooldown = getMs(cooldown);
					if (rawCooldown > 0) {
						cooldownTimer = scheduleTimer(rawCooldown, () => {
							cooldownTimer = undefined;
						});
					}
				}

				emit(outcome);
			});
		}));
	};

	const abort = (): void => {
		const hadWork = currentController !== undefined;
		if (cooldownTimer !== undefined) {
			cooldownTimer();
			cooldownTimer = undefined;
		}
		// Detach the prior generation and settle its callers before dispatching cancellation, so a
		// re-entrant reset or run from an abort listener sees a clean slot.
		const priorController = currentController;
		const priorResolve = currentResolve;
		currentController = undefined;
		currentResolve = undefined;
		priorResolve?.(_abortedNil);
		if (hadWork) { emit(_abortedNil); }
		priorController?.abort();
	};

	return withManagerMeta(
		{
			get state() {
				return currentState;
			},
			run,
			abort,
			subscribe: (cb) => {
				subscribers.add(cb);
				if (currentState.kind !== "Idle") {
					cb(currentState);
				}
				return () => subscribers.delete(cb);
			},
			reset: () => {
				if (cooldownTimer !== undefined) {
					cooldownTimer();
					cooldownTimer = undefined;
				}
				const priorController = currentController;
				const priorResolve = currentResolve;
				currentController = undefined;
				currentResolve = undefined;
				priorResolve?.(_abortedNil);
				emit(_idle);
				priorController?.abort();
			},
			poll: ({ every }: { every: Duration; }) => (...args: Args) => {
				void run(...args);
				return schedulePollRepeat(every, () => void run(...args));
			},
		},
		id,
		op.id,
	);
};

export const makeQueue = <Args extends readonly unknown[], E, A>(
	op: Op<Args, E, A>,
	maxSize?: number,
	overflow?: "drop" | "replace-last",
	concurrency?: number,
	dedupe?: (a: Args, b: Args) => boolean,
	retryOptions?: RetryPolicy<E>,
	timeoutOptions?: TimeoutPolicy<any>,
	id?: string,
): Op.Manager<Args, E, A, Op.State<E, A>> => {
	const maxConcurrency = concurrency !== undefined && Number.isInteger(concurrency) && concurrency > 0 ? concurrency : 1;
	const maxQueueSize = maxSize === undefined ? undefined : Number.isInteger(maxSize) && maxSize > 0 ? maxSize : 1;
	let currentState: Op.State<E, A> = _idle;
	let generation = 0;
	let inFlight = 0;
	const queue: Array<{ input: Args; resolve: (o: Op.Outcome<E, A>) => void; }> = [];
	const running = new Map<AbortController, (outcome: Op.Outcome<E, A>) => void>();
	const subscribers = new Set<(state: Op.State<E, A>) => void>();

	let emitVersion = 0;
	const emit = (state: Op.State<E, A>): void => {
		const version = ++emitVersion;
		currentState = state;
		for (const cb of [...subscribers]) {
			// A subscriber may re-enter and transition the manager; the nested emit already
			// delivered the newer state, so skip the stale pass and any removed listener.
			if (version !== emitVersion) { return; }
			if (!subscribers.has(cb)) { continue; }
			cb(state);
		}
	};

	const startOne = (
		args: Args,
		resolve: (o: Op.Outcome<E, A>) => void,
		myGeneration: number,
		preReserved = false,
	): void => {
		if (!preReserved) { inFlight++; }
		const controller = new AbortController();
		running.set(controller, resolve);
		emit(_pending);
		if (controller.signal.aborted || generation !== myGeneration) {
			return;
		}

		// Passing emit directly is safe: cancellation aborts every running controller,
		// causing runWithRetry to exit early before onRetrying fires.
		const onRetrying = retryOptions ? emit : undefined;

		execute(op, args, controller, retryOptions, timeoutOptions, onRetrying).then((outcome) => {
			running.delete(controller);

			if (generation !== myGeneration) {
				resolve(_abortedNil);
				return;
			}

			inFlight--;
			resolve(outcome);

			const reservedItems: Array<{ input: Args; resolve: (o: Op.Outcome<E, A>) => void; }> = [];
			while (inFlight < maxConcurrency && queue.length > 0) {
				const next = queue.shift()!;
				inFlight++;
				reservedItems.push(next);
			}

			emit(outcome);

			if (generation !== myGeneration) {
				for (const item of reservedItems) {
					item.resolve(_abortedNil);
				}
				return;
			}

			for (const item of reservedItems) {
				startOne(item.input, item.resolve, myGeneration, true);
			}
		});
	};

	const run = (...args: Args): Deferred<Op.Outcome<E, A>> => {
		const myGeneration = generation;

		// Dedupe: scan queue for a matching item — drop the duplicate, new item takes its place.
		if (dedupe !== undefined) {
			const idx = queue.findIndex((item) => dedupe(args, item.input));
			if (idx !== -1) {
				// oxlint-disable-next-line prefer-destructuring
				const dup = queue.splice(idx, 1)[0];
				dup.resolve(_droppedNil);
			}
		}

		// Slot available — start immediately.
		if (inFlight < maxConcurrency && queue.length === 0) {
			return Deferred.from.Promise(new Promise<Op.Outcome<E, A>>((resolve) => {
				startOne(args, resolve, myGeneration);
			}));
		}

		// Queue has capacity (unbounded when maxSize is undefined).
		if (maxQueueSize === undefined || queue.length < maxQueueSize) {
			return Deferred.from.Promise(new Promise<Op.Outcome<E, A>>((resolve) => {
				queue.push({ input: args, resolve });
				emit({ kind: "Queued", position: queue.length - 1 });
			}));
		}

		// Queue is full — apply overflow policy.
		if (overflow === "replace-last") {
			return Deferred.from.Promise(new Promise<Op.Outcome<E, A>>((resolve) => {
				const tail = queue.pop()!;
				tail.resolve(_evictedNil);
				queue.push({ input: args, resolve });
				emit({ kind: "Queued", position: queue.length - 1 });
			}));
		}

		// Drop (default when maxSize is set).
		return droppedDeferred;
	};

	const cancel = (reset: boolean): void => {
		const hadWork = inFlight > 0 || queue.length > 0;
		generation++;
		// Settle this generation before dispatching signals. A listener may immediately
		// claim any freed slot, including one previously held by a different controller.
		const controllers = [...running.keys()];
		for (const resolve of running.values()) { resolve(_abortedNil); }
		running.clear();
		for (const item of queue) { item.resolve(_abortedNil); }
		queue.length = 0;
		inFlight = 0;
		if (reset) { emit(_idle); }
		else if (hadWork) { emit(_abortedNil); }
		for (const controller of controllers) { controller.abort(); }
	};

	return withManagerMeta(
		{
			get state() {
				return currentState;
			},
			run,
			abort: () => cancel(false),
			subscribe: (cb) => {
				subscribers.add(cb);
				if (currentState.kind !== "Idle") {
					cb(currentState);
				}
				return () => subscribers.delete(cb);
			},
			reset: () => cancel(true),
			poll: ({ every }: { every: Duration; }) => (...args: Args) => {
				void run(...args);
				return schedulePollRepeat(every, () => void run(...args));
			},
		},
		id,
		op.id,
	);
};

export const makeBuffered = <Args extends readonly unknown[], E, A>(
	op: Op<Args, E, A>,
	maxSize?: number,
	retryOptions?: RetryPolicy<E>,
	timeoutOptions?: TimeoutPolicy<any>,
	id?: string,
): Op.Manager<Args, E, A, Op.State<E, A>> => {
	const bufferSize = maxSize !== undefined && Number.isInteger(maxSize) && maxSize > 0 ? maxSize : 1;
	let currentState: Op.State<E, A> = _idle;
	let currentController: AbortController | undefined;
	let currentResolve: ((o: Op.Outcome<E, A>) => void) | undefined;
	const buffer: Array<{ input: Args; resolve: (o: Op.Outcome<E, A>) => void; }> = [];
	let reserved: { input: Args; resolve: (o: Op.Outcome<E, A>) => void; } | undefined;
	const subscribers = new Set<(state: Op.State<E, A>) => void>();

	let emitVersion = 0;
	const emit = (state: Op.State<E, A>): void => {
		const version = ++emitVersion;
		currentState = state;
		for (const cb of [...subscribers]) {
			// A subscriber may re-enter and transition the manager; the nested emit already
			// delivered the newer state, so skip the stale pass and any removed listener.
			if (version !== emitVersion) { return; }
			if (!subscribers.has(cb)) { continue; }
			cb(state);
		}
	};

	const startRun = (args: Args, resolve: (o: Op.Outcome<E, A>) => void): void => {
		currentResolve = resolve;
		currentController = new AbortController();
		const controller = currentController;
		emit(_pending);
		if (currentController !== controller || controller.signal.aborted) { return; }

		// Passing emit directly is safe: buffered calls run strictly sequentially, and abort()
		// calls controller.abort(), causing runWithRetry to exit early before onRetrying fires.
		const onRetrying = retryOptions ? emit : undefined;

		execute(op, args, controller, retryOptions, timeoutOptions, onRetrying).then((outcome) => {
			if (currentController !== controller) { return; }
			const r = currentResolve;
			currentResolve = undefined;
			currentController = undefined;
			reserved = buffer.shift();
			r?.(outcome);
			emit(outcome);
			if (reserved !== undefined) {
				const next = reserved;
				reserved = undefined;
				startRun(next.input, next.resolve);
			}
		});
	};

	const run = (...args: Args): Deferred<Op.Outcome<E, A>> =>
		Deferred.from.Promise(new Promise<Op.Outcome<E, A>>((resolve) => {
			if (currentController === undefined && reserved === undefined && buffer.length === 0) {
				startRun(args, resolve);
			} else if (buffer.length < bufferSize) {
				// Buffer has capacity — enqueue.
				buffer.push({ input: args, resolve });
				emit({ kind: "Queued", position: buffer.length - 1 });
			} else {
				// Buffer full — evict oldest (head) and enqueue new item.
				const evicted = buffer.shift()!;
				evicted.resolve(_evictedNil);
				buffer.push({ input: args, resolve });
				emit({ kind: "Queued", position: buffer.length - 1 });
			}
		}));

	const abort = (): void => {
		const hadWork = currentController !== undefined || reserved !== undefined || buffer.length > 0;
		// Detach the prior generation and settle its callers before dispatching cancellation. An
		// abort listener may start a replacement run, and that new work must not be consumed by
		// this pass.
		const priorController = currentController;
		const priorResolve = currentResolve;
		const priorReserved = reserved;
		const priorBuffer = buffer.splice(0, buffer.length);
		currentController = undefined;
		currentResolve = undefined;
		reserved = undefined;
		priorResolve?.(_abortedNil);
		priorReserved?.resolve(_abortedNil);
		for (const item of priorBuffer) {
			item.resolve(_abortedNil);
		}
		if (hadWork) { emit(_abortedNil); }
		priorController?.abort();
	};

	return withManagerMeta(
		{
			get state() {
				return currentState;
			},
			run,
			abort,
			subscribe: (cb) => {
				subscribers.add(cb);
				if (currentState.kind !== "Idle") {
					cb(currentState);
				}
				return () => subscribers.delete(cb);
			},
			reset: () => {
				const priorController = currentController;
				const priorResolve = currentResolve;
				const priorReserved = reserved;
				const priorBuffer = buffer.splice(0, buffer.length);
				currentController = undefined;
				currentResolve = undefined;
				reserved = undefined;
				priorResolve?.(_abortedNil);
				priorReserved?.resolve(_abortedNil);
				for (const item of priorBuffer) {
					item.resolve(_abortedNil);
				}
				emit(_idle);
				priorController?.abort();
			},
			poll: ({ every }: { every: Duration; }) => (...args: Args) => {
				void run(...args);
				return schedulePollRepeat(every, () => void run(...args));
			},
		},
		id,
		op.id,
	);
};

export const makeDebounced = <Args extends readonly unknown[], E, A>(
	op: Op<Args, E, A>,
	duration: Duration,
	leading: boolean,
	maxWait?: Duration,
	retryOptions?: RetryPolicy<E>,
	timeoutOptions?: TimeoutPolicy<any>,
	id?: string,
): Op.Manager<Args, E, A, Op.State<E, A>> => {
	let currentState: Op.State<E, A> = _idle;
	let executionEpoch = 0;
	// Trailing execution state
	let latestTrailingController: AbortController | undefined;
	const trailingResolvers = new Map<AbortController, (o: Op.Outcome<E, A>) => void>();
	// Leading execution state
	let leadingController: AbortController | undefined;
	let leadingResolve: ((o: Op.Outcome<E, A>) => void) | undefined;
	// Pending (waiting for timer) state
	let pendingResolve: ((o: Op.Outcome<E, A>) => void) | undefined;
	let timerId: (() => void) | undefined;
	let pendingInput: Args | undefined;
	let firstCallAt = 0; // timestamp of first call in current burst; 0 = no burst
	const subscribers = new Set<(state: Op.State<E, A>) => void>();

	let emitVersion = 0;
	const emit = (state: Op.State<E, A>): void => {
		const version = ++emitVersion;
		currentState = state;
		for (const cb of [...subscribers]) {
			// A subscriber may re-enter and transition the manager; the nested emit already
			// delivered the newer state, so skip the stale pass and any removed listener.
			if (version !== emitVersion) { return; }
			if (!subscribers.has(cb)) { continue; }
			cb(state);
		}
	};

	const fireLeading = (args: Args, resolve: (o: Op.Outcome<E, A>) => void): void => {
		const myEpoch = ++executionEpoch;
		leadingController = new AbortController();
		const controller = leadingController;
		leadingResolve = resolve;
		emit(_pending);
		if (leadingController !== controller || controller.signal.aborted) { return; }

		const onRetrying = retryOptions
			? (r: Op.Retrying<E>) => {
				if (executionEpoch === myEpoch && leadingController === controller) {
					emit(r);
				}
			}
			: undefined;

		execute(op, args, controller, retryOptions, timeoutOptions, onRetrying).then((outcome) => {
			if (leadingController !== controller) { return; }
			const r = leadingResolve;
			leadingResolve = undefined;
			leadingController = undefined;
			r?.(outcome);
			if (executionEpoch === myEpoch) {
				emit(outcome);
			}
		});
	};

	const fireTrailing = (): void => {
		timerId = undefined;
		firstCallAt = 0;
		const capturedResolve = pendingResolve;
		pendingResolve = undefined;
		if (capturedResolve === undefined) { return; // leading-only burst — no trailing call pending
		 }
		const toRun = pendingInput as Args;
		pendingInput = undefined;
		const myEpoch = ++executionEpoch;
		const controller = new AbortController();
		latestTrailingController = controller;
		trailingResolvers.set(controller, capturedResolve);
		emit(_pending);
		if (latestTrailingController !== controller || controller.signal.aborted) { return; }

		// Guard required: fireTrailing runs when the debounce timer expires without aborting
		// an in-flight execution, so retries from the predecessor must not overwrite current state.
		const onRetrying = retryOptions
			? (r: Op.Retrying<E>) => {
				if (latestTrailingController === controller && executionEpoch === myEpoch) { emit(r); }
			}
			: undefined;

		execute(op, toRun, controller, retryOptions, timeoutOptions, onRetrying).then((outcome) => {
			const r = trailingResolvers.get(controller);
			trailingResolvers.delete(controller);
			r?.(outcome);
			if (latestTrailingController === controller && executionEpoch === myEpoch) {
				latestTrailingController = undefined;
				emit(outcome);
			}
		});
	};

	const scheduleTrailing = (): void => {
		if (timerId !== undefined) { timerId(); }
		let delay = getMs(duration);
		if (maxWait !== undefined && firstCallAt > 0) {
			const maxDelay = firstCallAt + getMs(maxWait) - Date.now();
			delay = Math.min(getMs(duration), Math.max(0, maxDelay));
		}
		timerId = scheduleTimer(delay, fireTrailing);
	};

	const inDebounceWindow = (): boolean =>
		timerId !== undefined || leadingController !== undefined || trailingResolvers.size > 0;

	const run = (...args: Args): Deferred<Op.Outcome<E, A>> =>
		Deferred.from.Promise(new Promise<Op.Outcome<E, A>>((resolve) => {
			if (!inDebounceWindow()) {
				// Fresh start.
				firstCallAt = Date.now();
				if (leading) {
					const epoch = executionEpoch;
					fireLeading(args, resolve);
					if (executionEpoch === epoch + 1 && leadingController !== undefined) { scheduleTrailing(); }
				} else {
					pendingInput = args;
					pendingResolve = resolve;
					scheduleTrailing();
				}
			} else {
				// In debounce window — replace pending trailing call.
				if (firstCallAt === 0) { firstCallAt = Date.now(); }
				const prev = pendingResolve;
				pendingInput = args;
				pendingResolve = resolve;
				prev?.(_evictedNil);
				scheduleTrailing();
			}
		}));

	const abort = (): void => {
		const hadWork = leadingController !== undefined || trailingResolvers.size > 0;
		if (timerId !== undefined) {
			timerId();
			timerId = undefined;
		}
		pendingInput = undefined;
		firstCallAt = 0;
		// Detach the prior generation and settle its callers before dispatching cancellation, so a
		// re-entrant reset or run from an abort listener sees a clean debounce window.
		const priorLeadingController = leadingController;
		const priorLeadingResolve = leadingResolve;
		leadingController = undefined;
		leadingResolve = undefined;
		const priorTrailing = Array.from(trailingResolvers);
		trailingResolvers.clear();
		latestTrailingController = undefined;
		const pr = pendingResolve;
		pendingResolve = undefined;
		priorLeadingResolve?.(_abortedNil);
		for (const [, r] of priorTrailing) {
			r(_abortedNil);
		}
		pr?.(_abortedNil);
		if (hadWork) { emit(_abortedNil); }
		priorLeadingController?.abort();
		for (const [c] of priorTrailing) {
			c.abort();
		}
	};

	return withManagerMeta(
		{
			get state() {
				return currentState;
			},
			run,
			abort,
			subscribe: (cb) => {
				subscribers.add(cb);
				if (currentState.kind !== "Idle") {
					cb(currentState);
				}
				return () => subscribers.delete(cb);
			},
			reset: () => {
				if (timerId !== undefined) {
					timerId();
					timerId = undefined;
				}
				pendingInput = undefined;
				firstCallAt = 0;
				const priorLeadingController = leadingController;
				const priorLeadingResolve = leadingResolve;
				leadingController = undefined;
				leadingResolve = undefined;
				const priorTrailing = Array.from(trailingResolvers);
				trailingResolvers.clear();
				latestTrailingController = undefined;
				const pr = pendingResolve;
				pendingResolve = undefined;
				priorLeadingResolve?.(_abortedNil);
				for (const [, r] of priorTrailing) {
					r(_abortedNil);
				}
				pr?.(_abortedNil);
				emit(_idle);
				priorLeadingController?.abort();
				for (const [c] of priorTrailing) {
					c.abort();
				}
			},
			poll: ({ every }: { every: Duration; }) => (...args: Args) => {
				void run(...args);
				return schedulePollRepeat(every, () => void run(...args));
			},
		},
		id,
		op.id,
	);
};

export const makeThrottled = <Args extends readonly unknown[], E, A>(
	op: Op<Args, E, A>,
	duration: Duration,
	trailing: boolean,
	retryOptions?: RetryPolicy<E>,
	timeoutOptions?: TimeoutPolicy<any>,
	id?: string,
): Op.Manager<Args, E, A, Op.State<E, A>> => {
	let currentState: Op.State<E, A> = _idle;
	let executionEpoch = 0;
	let latestController: AbortController | undefined;
	const inFlightResolvers = new Map<AbortController, (o: Op.Outcome<E, A>) => void>();
	let cooldownTimer: (() => void) | undefined;
	let pendingInput: Args | undefined;
	let pendingResolve: ((o: Op.Outcome<E, A>) => void) | undefined;
	const subscribers = new Set<(state: Op.State<E, A>) => void>();

	let emitVersion = 0;
	const emit = (state: Op.State<E, A>): void => {
		const version = ++emitVersion;
		currentState = state;
		for (const cb of [...subscribers]) {
			// A subscriber may re-enter and transition the manager; the nested emit already
			// delivered the newer state, so skip the stale pass and any removed listener.
			if (version !== emitVersion) { return; }
			if (!subscribers.has(cb)) { continue; }
			cb(state);
		}
	};

	const fireOp = (args: Args, resolve: (o: Op.Outcome<E, A>) => void): void => {
		const myEpoch = ++executionEpoch;
		const controller = new AbortController();
		latestController = controller;
		inFlightResolvers.set(controller, resolve);
		emit(_pending);
		if (latestController !== controller || controller.signal.aborted) { return; }

		// Guard required: fireOp for trailing execution starts when cooldown expires without aborting
		// an in-flight execution, so retries from the predecessor must not overwrite current state.
		const onRetrying = retryOptions
			? (r: Op.Retrying<E>) => {
				if (latestController === controller && executionEpoch === myEpoch) { emit(r); }
			}
			: undefined;

		execute(op, args, controller, retryOptions, timeoutOptions, onRetrying).then((outcome) => {
			const r = inFlightResolvers.get(controller);
			inFlightResolvers.delete(controller);
			r?.(outcome);
			if (latestController === controller && executionEpoch === myEpoch) {
				latestController = undefined;
				emit(outcome);
			}
		});
	};

	const startCooldown = (): void => {
		cooldownTimer = scheduleTimer(getMs(duration), () => {
			cooldownTimer = undefined;
			if (trailing && pendingInput !== undefined) {
				const toRun = pendingInput as Args;
				const resolve = pendingResolve!;
				pendingInput = undefined;
				pendingResolve = undefined;
				startCooldown(); // trailing fire holds its own cooldown window
				fireOp(toRun, resolve);
			}
		});
	};

	const run = (...args: Args): Deferred<Op.Outcome<E, A>> => {
		if (cooldownTimer !== undefined) {
			if (!trailing) {
				return droppedDeferred;
			}
			return Deferred.from.Promise(new Promise<Op.Outcome<E, A>>((resolve) => {
				const prev = pendingResolve;
				pendingInput = args;
				pendingResolve = resolve;
				prev?.(_evictedNil);
			}));
		}
		return Deferred.from.Promise(new Promise<Op.Outcome<E, A>>((resolve) => {
			startCooldown();
			fireOp(args, resolve);
		}));
	};

	const abort = (): void => {
		const hadWork = inFlightResolvers.size > 0 || pendingResolve !== undefined;
		if (cooldownTimer !== undefined) {
			cooldownTimer();
			cooldownTimer = undefined;
		}
		// Detach the prior generation and settle its callers before dispatching cancellation.
		const priorInFlight = Array.from(inFlightResolvers);
		inFlightResolvers.clear();
		latestController = undefined;
		const pr = pendingResolve;
		pendingResolve = undefined;
		pendingInput = undefined;
		for (const [, r] of priorInFlight) {
			r(_abortedNil);
		}
		pr?.(_abortedNil);
		if (hadWork) { emit(_abortedNil); }
		for (const [c] of priorInFlight) {
			c.abort();
		}
	};

	return withManagerMeta(
		{
			get state() {
				return currentState;
			},
			run,
			abort,
			subscribe: (cb) => {
				subscribers.add(cb);
				if (currentState.kind !== "Idle") {
					cb(currentState);
				}
				return () => subscribers.delete(cb);
			},
			reset: () => {
				if (cooldownTimer !== undefined) {
					cooldownTimer();
					cooldownTimer = undefined;
				}
				const priorInFlight = Array.from(inFlightResolvers);
				inFlightResolvers.clear();
				latestController = undefined;
				pendingInput = undefined;
				const pr = pendingResolve;
				pendingResolve = undefined;
				for (const [, r] of priorInFlight) {
					r(_abortedNil);
				}
				pr?.(_abortedNil);
				emit(_idle);
				for (const [c] of priorInFlight) {
					c.abort();
				}
			},
			poll: ({ every }: { every: Duration; }) => (...args: Args) => {
				void run(...args);
				return schedulePollRepeat(every, () => void run(...args));
			},
		},
		id,
		op.id,
	);
};

export const makeConcurrent = <Args extends readonly unknown[], E, A>(
	op: Op<Args, E, A>,
	n: number,
	overflow: "queue" | "drop",
	retryOptions?: RetryPolicy<E>,
	timeoutOptions?: TimeoutPolicy<any>,
	id?: string,
): Op.Manager<Args, E, A, Op.State<E, A>> => {
	const maxConcurrency = Number.isInteger(n) && n > 0 ? n : 1;
	let currentState: Op.State<E, A> = _idle;
	let inflight = 0;
	let generation = 0;
	const controllers = new Set<AbortController>();
	const inflightResolvers: Array<(o: Op.Outcome<E, A>) => void> = [];
	const overflowQueue: Array<{ input: Args; resolve: (o: Op.Outcome<E, A>) => void; }> = [];
	const subscribers = new Set<(state: Op.State<E, A>) => void>();

	let emitVersion = 0;
	const emit = (state: Op.State<E, A>): void => {
		const version = ++emitVersion;
		currentState = state;
		for (const cb of [...subscribers]) {
			// A subscriber may re-enter and transition the manager; the nested emit already
			// delivered the newer state, so skip the stale pass and any removed listener.
			if (version !== emitVersion) { return; }
			if (!subscribers.has(cb)) { continue; }
			cb(state);
		}
	};

	const startOne = (
		args: Args,
		resolve: (o: Op.Outcome<E, A>) => void,
		myGeneration: number,
		preReserved = false,
	): void => {
		if (!preReserved) { inflight++; }
		const controller = new AbortController();
		controllers.add(controller);
		inflightResolvers.push(resolve);
		emit(_pending);
		if (controller.signal.aborted || generation !== myGeneration) {
			return;
		}

		// Passing emit directly is safe: abort() aborts all controllers,
		// causing runWithRetry to exit early before onRetrying fires.
		const onRetrying = retryOptions ? emit : undefined;

		execute(op, args, controller, retryOptions, timeoutOptions, onRetrying).then((outcome) => {
			controllers.delete(controller);
			const idx = inflightResolvers.indexOf(resolve);
			if (idx !== -1) { inflightResolvers.splice(idx, 1); }

			if (generation !== myGeneration) {
				resolve(_abortedNil);
				return;
			}

			inflight--;
			resolve(outcome);

			const reservedItems: Array<{ input: Args; resolve: (o: Op.Outcome<E, A>) => void; }> = [];
			while (inflight < maxConcurrency && overflowQueue.length > 0) {
				const next = overflowQueue.shift()!;
				inflight++;
				reservedItems.push(next);
			}

			emit(outcome);

			if (generation !== myGeneration) {
				for (const item of reservedItems) {
					item.resolve(_abortedNil);
				}
				return;
			}

			for (const item of reservedItems) {
				startOne(item.input, item.resolve, myGeneration, true);
			}
		});
	};

	const run = (...args: Args): Deferred<Op.Outcome<E, A>> => {
		const myGeneration = generation;

		if (inflight < maxConcurrency && overflowQueue.length === 0) {
			return Deferred.from.Promise(new Promise<Op.Outcome<E, A>>((resolve) => {
				startOne(args, resolve, myGeneration);
			}));
		}

		if (overflow === "drop") {
			return droppedDeferred;
		}

		return Deferred.from.Promise(new Promise<Op.Outcome<E, A>>((resolve) => {
			overflowQueue.push({ input: args, resolve });
			emit({ kind: "Queued", position: overflowQueue.length - 1 });
		}));
	};

	const abort = (): void => {
		const hadWork = inflight > 0 || overflowQueue.length > 0;
		generation++;
		// Detach the prior generation and settle its callers before dispatching cancellation, so a
		// replacement run started by an abort listener belongs to the new generation.
		const priorControllers = Array.from(controllers);
		const priorResolvers = inflightResolvers.splice(0, inflightResolvers.length);
		const priorQueue = overflowQueue.splice(0, overflowQueue.length);
		inflight = 0;
		for (const c of priorControllers) {
			controllers.delete(c);
		}
		for (const r of priorResolvers) {
			r(_abortedNil);
		}
		for (const item of priorQueue) {
			item.resolve(_abortedNil);
		}
		if (hadWork) { emit(_abortedNil); }
		for (const c of priorControllers) {
			c.abort();
		}
	};

	return withManagerMeta(
		{
			get state() {
				return currentState;
			},
			run,
			abort,
			subscribe: (cb) => {
				subscribers.add(cb);
				if (currentState.kind !== "Idle") {
					cb(currentState);
				}
				return () => subscribers.delete(cb);
			},
			reset: () => {
				generation++;
				const priorControllers = Array.from(controllers);
				const priorResolvers = inflightResolvers.splice(0, inflightResolvers.length);
				const priorQueue = overflowQueue.splice(0, overflowQueue.length);
				inflight = 0;
				for (const c of priorControllers) {
					controllers.delete(c);
				}
				for (const r of priorResolvers) {
					r(_abortedNil);
				}
				for (const item of priorQueue) {
					item.resolve(_abortedNil);
				}
				emit(_idle);
				for (const c of priorControllers) {
					c.abort();
				}
			},
			poll: ({ every }: { every: Duration; }) => (...args: Args) => {
				void run(...args);
				return schedulePollRepeat(every, () => void run(...args));
			},
		},
		id,
		op.id,
	);
};

export const makeKeyed = <Args extends readonly unknown[], K, E, A>(
	op: Op<Args, E, A>,
	keyFn: (...args: Args) => K,
	perKey: "exclusive" | "restartable",
	retryOptions?: RetryPolicy<E>,
	timeoutOptions?: TimeoutPolicy<any>,
	id?: string,
): Op.KeyedManager<Args, K, E, Op.KeyedExclusivePerKey<E, A> | Op.KeyedRestartablePerKey<E, A> | Op.Retrying<E>> => {
	type PerKeyS = Op.KeyedExclusivePerKey<E, A> | Op.KeyedRestartablePerKey<E, A> | Op.Retrying<E>;
	const stateMap = new Map<K, PerKeyS>();
	const slots = new Map<K, { controller: AbortController; resolve: (o: Op.Outcome<E, A>) => void; }>();
	const subscribers = new Set<(state: ReadonlyMap<K, PerKeyS>) => void>();

	let emitVersion = 0;
	let snapshotCache: ReadonlyMap<K, PerKeyS> | undefined;
	const snapshot = (): ReadonlyMap<K, PerKeyS> => (snapshotCache ??= new Map(stateMap) as ReadonlyMap<K, PerKeyS>);
	const emitSnapshot = (): void => {
		// A transition invalidates the cached map even without subscribers, so a `state` reader
		// (like useSyncExternalStore) sees a new stable reference for the new state.
		snapshotCache = undefined;
		if (subscribers.size === 0) { return; }
		const version = ++emitVersion;
		const current = snapshot();
		for (const cb of [...subscribers]) {
			if (version !== emitVersion) { return; }
			if (!subscribers.has(cb)) { continue; }
			cb(current);
		}
	};

	const run = (...args: Args): Deferred<Op.Outcome<E, A>> => {
		const k = keyFn(...args);

		const existing = slots.get(k);
		if (existing && perKey === "exclusive") { return droppedDeferred; }

		return Deferred.from.Promise(new Promise<Op.Outcome<E, A>>((resolve) => {
			const controller = new AbortController();
			slots.set(k, { controller, resolve });
			if (existing) {
				existing.resolve(_replacedNil);
				existing.controller.abort();
				if (slots.get(k)?.controller !== controller) { return; }
			}
			stateMap.set(k, _pending as PerKeyS);
			emitSnapshot();

			if (controller.signal.aborted || slots.get(k)?.controller !== controller) {
				return;
			}

			const onRetrying = retryOptions
				? (state: Op.Retrying<E>) => {
					stateMap.set(k, state as PerKeyS);
					emitSnapshot();
				}
				: undefined;

			execute(op, args, controller, retryOptions, timeoutOptions, onRetrying).then((outcome) => {
				const slot = slots.get(k);
				if (!slot || slot.controller !== controller) {
					resolve(_abortedNil);
					return;
				}
				slots.delete(k);
				stateMap.set(k, outcome as PerKeyS);
				resolve(outcome);
				emitSnapshot();
			});
		}));
	};

	const abort = (...abortArgs: [key?: K]): void => {
		if (abortArgs.length > 0) {
			const key = abortArgs[0] as K;
			const slot = slots.get(key);
			if (slot) {
				// Detach, settle, and publish before dispatching the signal: an abort listener
				// that starts replacement work for the same key must keep its new slot.
				slots.delete(key);
				stateMap.set(key, _abortedNil as PerKeyS);
				slot.resolve(_abortedNil);
				emitSnapshot();
				slot.controller.abort();
			}
		} else {
			const hadWork = slots.size > 0;
			const entries = [...slots];
			slots.clear();
			for (const [k] of entries) {
				stateMap.set(k, _abortedNil as PerKeyS);
			}
			for (const [, slot] of entries) {
				slot.resolve(_abortedNil);
			}
			if (hadWork) { emitSnapshot(); }
			for (const [, slot] of entries) {
				slot.controller.abort();
			}
		}
	};

	return withManagerMeta(
		{
			get state() {
				return snapshot();
			},
			run: run as (...args: Args) => Deferred<Exclude<PerKeyS, Op.Pending | Op.Retrying<E>>>,
			abort,
			subscribe: (cb) => {
				subscribers.add(cb);
				if (stateMap.size > 0) {
					cb(snapshot());
				}
				return () => subscribers.delete(cb);
			},
			reset: () => {
				const entries = [...slots];
				slots.clear();
				stateMap.clear();
				for (const [, slot] of entries) {
					slot.resolve(_abortedNil);
				}
				emitSnapshot();
				for (const [, slot] of entries) {
					slot.controller.abort();
				}
			},
			poll: ({ every }: { every: Duration; }) => (...args: Args) => {
				void run(...args);
				return schedulePollRepeat(every, () => void run(...args));
			},
		},
		id,
		op.id,
	);
};

export const makeOnce = <Args extends readonly unknown[], E, A>(
	op: Op<Args, E, A>,
	retryOptions?: RetryPolicy<E>,
	timeoutOptions?: TimeoutPolicy<any>,
	id?: string,
): Op.Manager<Args, E, A, Op.State<E, A>> => {
	let currentState: Op.State<E, A> = _idle;
	let currentController: AbortController | undefined;
	let currentResolve: ((o: Op.Outcome<E, A>) => void) | undefined;
	const subscribers = new Set<(state: Op.State<E, A>) => void>();

	let emitVersion = 0;
	const emit = (state: Op.State<E, A>): void => {
		const version = ++emitVersion;
		currentState = state;
		for (const cb of [...subscribers]) {
			// A subscriber may re-enter and transition the manager; the nested emit already
			// delivered the newer state, so skip the stale pass and any removed listener.
			if (version !== emitVersion) { return; }
			if (!subscribers.has(cb)) { continue; }
			cb(state);
		}
	};

	const run = (...args: Args): Deferred<Op.Outcome<E, A>> => {
		// Terminal: once the manager leaves Idle, all subsequent calls are dropped.
		if (currentState.kind !== "Idle") {
			return droppedDeferred;
		}
		return Deferred.from.Promise(new Promise<Op.Outcome<E, A>>((resolve) => {
			currentResolve = resolve;
			currentController = new AbortController();
			const controller = currentController;
			emit(_pending);
			if (currentController !== controller || controller.signal.aborted) { return; }

			// Passing emit directly is safe: once drops subsequent runs, and abort()
			// calls controller.abort(), causing runWithRetry to exit early before onRetrying fires.
			const onRetrying = retryOptions ? emit : undefined;

			execute(op, args, controller, retryOptions, timeoutOptions, onRetrying).then((outcome) => {
				if (currentController !== controller) { return; }
				const r = currentResolve;
				currentResolve = undefined;
				currentController = undefined;
				r?.(outcome);
				emit(outcome);
			});
		}));
	};

	const abort = (): void => {
		const hadWork = currentController !== undefined;
		// Detach the prior generation and settle its callers before dispatching cancellation, so a
		// re-entrant reset or run from an abort listener sees the settled state.
		const priorController = currentController;
		const priorResolve = currentResolve;
		currentController = undefined;
		currentResolve = undefined;
		priorResolve?.(_abortedNil);
		if (hadWork) { emit(_abortedNil); }
		priorController?.abort();
	};

	return withManagerMeta(
		{
			get state() {
				return currentState;
			},
			run,
			abort,
			subscribe: (cb) => {
				subscribers.add(cb);
				if (currentState.kind !== "Idle") {
					cb(currentState);
				}
				return () => subscribers.delete(cb);
			},
			reset: () => {
				const priorController = currentController;
				const priorResolve = currentResolve;
				currentController = undefined;
				currentResolve = undefined;
				priorResolve?.(_abortedNil);
				emit(_idle);
				priorController?.abort();
			},
			poll: ({ every }: { every: Duration; }) => (...args: Args) => {
				void run(...args);
				return schedulePollRepeat(every, () => void run(...args));
			},
		},
		id,
		op.id,
	);
};

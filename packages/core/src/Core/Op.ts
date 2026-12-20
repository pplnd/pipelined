import type { MatchReturn } from "../internal/InternalTypes.ts";
import {
	makeBuffered,
	makeConcurrent,
	makeDebounced,
	makeExclusive,
	makeKeyed,
	makeOnce,
	makeQueue,
	makeRestartable,
	makeThrottled,
	OP_FACTORY,
} from "../internal/Op.util.ts";
import { Duration } from "../Types/Duration.ts";
import type { RetryPolicy } from "../Types/RetryPolicy.ts";
import type { TimeoutPolicy } from "../Types/TimeoutPolicy.ts";
import { Deferred } from "./Deferred.ts";
import type { Equality } from "./Equality.ts";
import { Maybe as CoreMaybe } from "./Maybe.ts";
import { Result as CoreResult } from "./Result.ts";
import type { Task } from "./Task.ts";

declare const _opBrand: unique symbol;

// ---------------------------------------------------------------------------
// Op<Args, E, A>
// ---------------------------------------------------------------------------

/**
 * A reusable description of asynchronous work.
 *
 * `Op.interpret` creates a manager that runs the work and controls overlapping calls. Each caller
 * receives its own outcome, while the manager exposes its current state to subscribers.
 *
 * @example
 * ```ts
 * const fetchUser = Op.make((id: string) =>
 *   Task.Result.tryCatch(
 *     (signal) =>
 *       fetch(`/users/${id}`, { signal }).then((r) => {
 *         if (!r.ok) throw new Error(`${r.status} ${r.statusText}`);
 *         return r.json() as Promise<User>;
 *       }),
 *     { onError: (error): ApiError => new ApiError(String(error)) },
 *   )
 * );
 *
 * const manager = Op.interpret(fetchUser, { strategy: "restartable" });
 * manager.subscribe(state => {
 *   if (Op.is.pending(state)) showSpinner();
 *   if (Op.Outcome.is.ok(state)) render(state.value);
 *   if (Op.Outcome.is.err(state)) showError(state.error);
 *   if (Op.Outcome.is.nil(state)) resetUI();
 * });
 * manager.run(userId);
 * ```
 */
export type Op<Args extends readonly unknown[] = readonly unknown[], E = unknown, A = unknown> = {
	/**
	 * An optional diagnostic identifier for this operation blueprint.
	 */
	readonly id?: string;
	readonly [Symbol.toStringTag]?: string;
	readonly [_opBrand]: { readonly _args: (...args: Args) => void; readonly _error: () => E; readonly _value: () => A; };
};

export namespace Op {
	/** Normalizes a factory parameter list into the tuple type carried by `Op<Args, …>`. */
	export type ToArgs<T> = [T] extends [void] ? [] : T extends readonly unknown[] ? T : [T];
	/** The settled result of one run: `Ok`, `Err`, or `Nil`. */
	export type Outcome<E, A> = Ok<A> | Err<E> | Nil;
	/** A successful outcome holding the produced value. */
	export type Ok<A> = { readonly kind: "OpOk"; } & { readonly value: A; };
	/** A failed outcome holding the modeled error. */
	export type Err<E> = { readonly kind: "OpErr"; } & { readonly error: E; };
	/** A run that ended without a value; `reason` says why. */
	export type Nil = { readonly kind: "OpNil"; } & { readonly reason: NilReason; };
	/** Why a run ended without a value: aborted, dropped, replaced, or evicted. */
	export type NilReason = "aborted" | "dropped" | "replaced" | "evicted";
	/** The run was cancelled through `manager.abort()` or an external signal. */
	export type AbortedNil = Nil & { readonly reason: "aborted"; };
	/** The run was rejected because another run was already active. */
	export type DroppedNil = Nil & { readonly reason: "dropped"; };
	/** The run was superseded by a newer one under the `restartable` strategy. */
	export type ReplacedNil = Nil & { readonly reason: "replaced"; };
	/** A waiting run was displaced by a newer call in a buffer or throttle slot. */
	export type EvictedNil = Nil & { readonly reason: "evicted"; };
	/** The full observable state of a manager: lifecycle states plus the settled outcome. */
	export type State<E, A> = Idle | Pending | Queued | Retrying<E> | Outcome<E, A>;
	/** No run has started yet. */
	export type Idle = { readonly kind: "Idle"; };
	/** A run is in flight. */
	export type Pending = { readonly kind: "Pending"; };
	/** A run is waiting in line; `position` is its zero-based place in the queue. */
	export type Queued = { readonly kind: "Queued"; } & { readonly position: number; };
	/** A failed attempt is waiting to retry; carries the attempt count, the last error, and the remaining delay. */
	export type Retrying<E> = { readonly kind: "Retrying"; } & {
		readonly attempt: number;
		readonly lastError: E;
		/** Zero for an immediate retry. */
		readonly nextRetryIn: Duration;
	};
	/** A running interpreter of an `Op`: runs work, controls overlap, and exposes the current state. */
	export type Manager<Args extends readonly unknown[], E, A, S extends State<E, A>> = {
		/**
		 * An optional diagnostic identifier for this running manager instance.
		 */
		readonly id?: string;
		readonly [Symbol.toStringTag]?: string;
		readonly state: S;
		/**
		 * Triggers execution of the operation with the given arguments.
		 * Resolves with the settled `Op.Outcome` wrapped in a `Deferred`.
		 *
		 * Coordinate concurrent runs using `Deferred.all` or `Deferred.race`.
		 *
		 * @example
		 * ```ts
		 * const outcome = await manager.run("user_123");
		 *
		 * // Coordinate concurrent runs:
		 * const [user, settings] = await Deferred.all([
		 *   userManager.run("user_123"),
		 *   settingsManager.run(),
		 * ]);
		 * ```
		 */
		run: (...args: Args) => Deferred<Exclude<S, Idle | Pending | Queued | Retrying<E>>>;
		abort: () => void;
		subscribe: (listener: (state: S) => void) => () => void;
		reset: () => void;
		/**
		 * Runs the operation immediately, then re-runs it on a repeating schedule until the
		 * returned stop function is called.
		 *
		 * Repeat boundaries are absolute positions on a monotonic clock, so timer jitter never
		 * accumulates, and any finite `every` is honored at full length. A non-finite,
		 * sub-millisecond, zero, or negative `every` schedules no repeat — the initial run
		 * still executes. The environment delivers each repeat at or after its boundary.
		 *
		 * @example
		 * ```ts
		 * const stopPolling = manager.poll({ every: Duration.seconds(30) })("user_123");
		 * stopPolling();
		 * ```
		 */
		poll: (options: { every: Duration; }) => (...args: Args) => () => void;
	};
	/** A per-key manager: runs are isolated by key and the state is a keyed map. */
	export type KeyedManager<Args extends readonly unknown[], K, E, PerKeyS> = {
		/**
		 * An optional diagnostic identifier for this running manager instance.
		 */
		readonly id?: string;
		readonly [Symbol.toStringTag]?: string;
		readonly state: ReadonlyMap<K, PerKeyS>;
		/**
		 * Triggers execution for the specific keyed item with the given arguments.
		 * Resolves with the settled `Op.Outcome` wrapped in a `Deferred`.
		 *
		 * Coordinate concurrent runs across keys using `Deferred.all` or `Deferred.race`.
		 *
		 * @example
		 * ```ts
		 * const [item1, item2] = await Deferred.all([
		 *   keyedManager.run("item_1"),
		 *   keyedManager.run("item_2"),
		 * ]);
		 * ```
		 */
		run: (...args: Args) => Deferred<Exclude<PerKeyS, Pending | Retrying<E>>>;
		abort: (key?: K) => void;
		subscribe: (listener: (state: ReadonlyMap<K, PerKeyS>) => void) => () => void;
		reset: () => void;
		/**
		 * Runs the operation immediately for the given key, then re-runs it on a repeating
		 * schedule until the returned stop function is called.
		 *
		 * Repeat boundaries are absolute positions on a monotonic clock, so timer jitter never
		 * accumulates, and any finite `every` is honored at full length. A non-finite,
		 * sub-millisecond, zero, or negative `every` schedules no repeat — the initial run
		 * still executes. The environment delivers each repeat at or after its boundary.
		 *
		 * @example
		 * ```ts
		 * const stopPolling = keyedManager.poll({ every: Duration.seconds(30) })("item_1");
		 * stopPolling();
		 * ```
		 */
		poll: (options: { every: Duration; }) => (...args: Args) => () => void;
	};
	/** Manager state under `strategy: "once"`. */
	export type OnceState<E, A> = Idle | Pending | Ok<A> | Err<E> | AbortedNil | DroppedNil;
	/** Manager state under `strategy: "once"` with a retry policy. */
	export type RetryableOnceState<E, A> = Idle | Pending | Retrying<E> | Ok<A> | Err<E> | AbortedNil | DroppedNil;
	/** Manager state under `strategy: "restartable"`. */
	export type RestartableState<E, A> = Idle | Pending | Ok<A> | Err<E> | AbortedNil | ReplacedNil;
	/** Manager state under `strategy: "restartable"` with a retry policy. */
	export type RetryableRestartableState<E, A> = Idle | Pending | Retrying<E> | Ok<A> | Err<E> | AbortedNil | ReplacedNil;
	/** Manager state under `strategy: "exclusive"`. */
	export type ExclusiveState<E, A> = Idle | Pending | Ok<A> | Err<E> | AbortedNil | DroppedNil;
	/** Manager state under `strategy: "exclusive"` with a retry policy. */
	export type RetryableExclusiveState<E, A> = Idle | Pending | Retrying<E> | Ok<A> | Err<E> | AbortedNil | DroppedNil;
	/** Manager state under `strategy: "queue"`. */
	export type QueueState<E, A> = Idle | Pending | Queued | Ok<A> | Err<E> | AbortedNil;
	/** Manager state under `strategy: "queue"` with a retry policy. */
	export type RetryableQueueState<E, A> = Idle | Pending | Queued | Retrying<E> | Ok<A> | Err<E> | AbortedNil;
	/** Queue state when overflow `"drop"` can reject new calls. */
	export type QueueDropState<E, A> = Idle | Pending | Queued | Ok<A> | Err<E> | AbortedNil | DroppedNil;
	/** Queue state with overflow `"drop"` and a retry policy. */
	export type RetryableQueueDropState<E, A> =
		| Idle
		| Pending
		| Queued
		| Retrying<E>
		| Ok<A>
		| Err<E>
		| AbortedNil
		| DroppedNil;
	/** Queue state when overflow `"replace-last"` can evict the newest waiting call. */
	export type QueueReplaceState<E, A> = Idle | Pending | Queued | Ok<A> | Err<E> | AbortedNil | EvictedNil;
	/** Queue state with overflow `"replace-last"` and a retry policy. */
	export type RetryableQueueReplaceState<E, A> =
		| Idle
		| Pending
		| Queued
		| Retrying<E>
		| Ok<A>
		| Err<E>
		| AbortedNil
		| EvictedNil;
	/** Queue state that can both drop new calls and evict waiting ones. */
	export type QueueDropAndReplaceState<E, A> =
		| Idle
		| Pending
		| Queued
		| Ok<A>
		| Err<E>
		| AbortedNil
		| DroppedNil
		| EvictedNil;
	/** Mixed drop/evict queue state with a retry policy. */
	export type RetryableQueueDropAndReplaceState<E, A> =
		| Idle
		| Pending
		| Queued
		| Retrying<E>
		| Ok<A>
		| Err<E>
		| AbortedNil
		| DroppedNil
		| EvictedNil;
	/** Manager state under `strategy: "buffered"`. */
	export type BufferedState<E, A> = Idle | Pending | Queued | Ok<A> | Err<E> | AbortedNil | EvictedNil;
	/** Buffered state with a retry policy. */
	export type RetryableBufferedState<E, A> =
		| Idle
		| Pending
		| Queued
		| Retrying<E>
		| Ok<A>
		| Err<E>
		| AbortedNil
		| EvictedNil;
	/** Manager state under `strategy: "debounced"`. */
	export type DebouncedState<E, A> = Idle | Pending | Ok<A> | Err<E> | AbortedNil | EvictedNil;
	/** Debounced state with a retry policy. */
	export type RetryableDebouncedState<E, A> = Idle | Pending | Retrying<E> | Ok<A> | Err<E> | AbortedNil | EvictedNil;
	/** Manager state under `strategy: "throttled"` without trailing execution. */
	export type ThrottledState<E, A> = Idle | Pending | Ok<A> | Err<E> | AbortedNil | DroppedNil;
	/** Throttled state with a retry policy. */
	export type RetryableThrottledState<E, A> = Idle | Pending | Retrying<E> | Ok<A> | Err<E> | AbortedNil | DroppedNil;
	/** Manager state under `strategy: "throttled"` with trailing execution. */
	export type ThrottledTrailingState<E, A> = Idle | Pending | Ok<A> | Err<E> | AbortedNil | EvictedNil;
	/** Throttled trailing state with a retry policy. */
	export type RetryableThrottledTrailingState<E, A> =
		| Idle
		| Pending
		| Retrying<E>
		| Ok<A>
		| Err<E>
		| AbortedNil
		| EvictedNil;
	/** Manager state under `strategy: "concurrent"` with overflow `"queue"`. */
	export type ConcurrentQueueState<E, A> = Idle | Pending | Queued | Ok<A> | Err<E> | AbortedNil;
	/** Concurrent queue state with a retry policy. */
	export type RetryableConcurrentQueueState<E, A> = Idle | Pending | Queued | Retrying<E> | Ok<A> | Err<E> | AbortedNil;
	/** Manager state under `strategy: "concurrent"` with overflow `"drop"`. */
	export type ConcurrentDropState<E, A> = Idle | Pending | Ok<A> | Err<E> | AbortedNil | DroppedNil;
	/** Concurrent drop state with a retry policy. */
	export type RetryableConcurrentDropState<E, A> =
		| Idle
		| Pending
		| Retrying<E>
		| Ok<A>
		| Err<E>
		| AbortedNil
		| DroppedNil;
	/** The state of one key under `perKey: "exclusive"`. */
	export type KeyedExclusivePerKey<E, A> = Pending | Ok<A> | Err<E> | AbortedNil | DroppedNil;
	/** The state of one key under `perKey: "restartable"`. */
	export type KeyedRestartablePerKey<E, A> = Pending | Ok<A> | Err<E> | AbortedNil | ReplacedNil;

	/**
	 * Execution strategy for `Op.interpret`.
	 */
	export type Strategy =
		| "once"
		| "restartable"
		| "exclusive"
		| "queue"
		| "buffered"
		| "debounced"
		| "throttled"
		| "concurrent"
		| "keyed";

	/**
	 * Overflow behavior when a queue or concurrency capacity is exceeded.
	 */
	export type Overflow = "queue" | "drop" | "replace-last";

	/**
	 * Concurrency policy per key for `strategy: "keyed"`.
	 */
	export type PerKey = "exclusive" | "restartable";

	/**
	 * Union of all valid option shapes accepted by `Op.interpret`.
	 */
	export type InterpretOptions<Args extends readonly unknown[] = readonly unknown[], E = unknown> =
		& (
			| ({ strategy: "once"; retry?: RetryPolicy<E>; } & { readonly timeout?: TimeoutPolicy<unknown>; })
			| ({ strategy: "restartable"; retry?: RetryPolicy<E>; } & { readonly minInterval?: Duration; } & {
				readonly timeout?: TimeoutPolicy<unknown>;
			})
			| ({ strategy: "exclusive"; retry?: RetryPolicy<E>; } & { readonly cooldown?: Duration; } & {
				readonly timeout?: TimeoutPolicy<unknown>;
			})
			| (
				& {
					strategy: "queue";
					retry?: RetryPolicy<E>;
					maxSize?: number;
					overflow?: "drop" | "replace-last";
					dedupe?: Equality<Args>;
				}
				& { readonly concurrency?: number; }
				& { readonly timeout?: TimeoutPolicy<unknown>; }
			)
			| ({ strategy: "buffered"; retry?: RetryPolicy<E>; } & { readonly maxSize?: number; } & {
				readonly timeout?: TimeoutPolicy<unknown>;
			})
			| ({ strategy: "debounced"; retry?: RetryPolicy<E>; leading?: boolean; maxWait?: Duration; } & {
				readonly duration: Duration;
			} & { readonly timeout?: TimeoutPolicy<unknown>; })
			| ({ strategy: "throttled"; retry?: RetryPolicy<E>; trailing?: boolean; } & { readonly duration: Duration; } & {
				readonly timeout?: TimeoutPolicy<unknown>;
			})
			| ({ strategy: "concurrent"; retry?: RetryPolicy<E>; overflow?: "queue" | "drop"; concurrency?: number; } & {
				readonly timeout?: TimeoutPolicy<unknown>;
			})
			| ({
				strategy: "keyed";
				perKey?: "exclusive" | "restartable";
				keyBy?: (...args: Args) => unknown;
				retry?: RetryPolicy<E>;
			} & { readonly timeout?: TimeoutPolicy<unknown>; })
		)
		& { readonly id?: string; };
}

// ---------------------------------------------------------------------------
// Op.interpret — internal helpers (not part of the public Op namespace)
// ---------------------------------------------------------------------------

// Helpers for implementation
const makeOk = <A>(value: A): Op.Ok<A> => ({ kind: "OpOk", value });
const makeErr = <const E>(error: E): Op.Err<E> => ({ kind: "OpErr", error });
const makeNil = (reason: Op.NilReason): Op.Nil => ({ kind: "OpNil", reason });

const isIdle = <E = unknown, A = unknown>(state: Op.State<E, A>): state is Op.Idle => state.kind === "Idle";
const isPending = <E = unknown, A = unknown>(state: Op.State<E, A>): state is Op.Pending => state.kind === "Pending";
const isQueued = <E = unknown, A = unknown>(state: Op.State<E, A>): state is Op.Queued => state.kind === "Queued";
const isRetrying = <E, A>(state: Op.State<E, A>): state is Op.Retrying<E> => state.kind === "Retrying";
const isSettled = <E, A>(state: Op.State<E, A>): state is Op.Outcome<E, A> =>
	state.kind === "OpOk" || state.kind === "OpErr" || state.kind === "OpNil";
const isOk = <E, A>(stateOrOutcome: Op.State<E, A>): stateOrOutcome is Op.Ok<A> => stateOrOutcome.kind === "OpOk";
const isErr = <E, A>(stateOrOutcome: Op.State<E, A>): stateOrOutcome is Op.Err<E> => stateOrOutcome.kind === "OpErr";
const isNil = <E, A>(stateOrOutcome: Op.State<E, A>): stateOrOutcome is Op.Nil => stateOrOutcome.kind === "OpNil";

function interpretFn<
	Args extends readonly unknown[],
	E,
	A,
	O
		extends (
			& (
				| ({ strategy: "once"; retry?: RetryPolicy<E>; } & { readonly timeout?: TimeoutPolicy<unknown>; })
				| ({ strategy: "restartable"; retry?: RetryPolicy<E>; } & { readonly minInterval?: Duration; } & {
					readonly timeout?: TimeoutPolicy<unknown>;
				})
				| ({ strategy: "exclusive"; retry?: RetryPolicy<E>; } & { readonly cooldown?: Duration; } & {
					readonly timeout?: TimeoutPolicy<unknown>;
				})
				| (
					& {
						strategy: "queue";
						retry?: RetryPolicy<E>;
						maxSize?: number;
						overflow?: "drop" | "replace-last";
						dedupe?: Equality<Args>;
					}
					& { readonly concurrency?: number; }
					& { readonly timeout?: TimeoutPolicy<unknown>; }
				)
				| ({ strategy: "buffered"; retry?: RetryPolicy<E>; } & { readonly maxSize?: number; } & {
					readonly timeout?: TimeoutPolicy<unknown>;
				})
				| ({ strategy: "debounced"; retry?: RetryPolicy<E>; leading?: boolean; maxWait?: Duration; } & {
					readonly duration: Duration;
				} & { readonly timeout?: TimeoutPolicy<unknown>; })
				| ({ strategy: "throttled"; retry?: RetryPolicy<E>; trailing?: boolean; } & { readonly duration: Duration; } & {
					readonly timeout?: TimeoutPolicy<unknown>;
				})
				| ({ strategy: "concurrent"; retry?: RetryPolicy<E>; overflow?: "queue" | "drop"; concurrency?: number; } & {
					readonly timeout?: TimeoutPolicy<unknown>;
				})
				| ({
					strategy: "keyed";
					perKey?: "exclusive" | "restartable";
					keyBy?: (...args: Args) => unknown;
					retry?: RetryPolicy<E>;
				} & { readonly timeout?: TimeoutPolicy<unknown>; })
			)
			& { readonly id?: string; }
		),
>(
	op: Op<Args, E, A>,
	options: O,
): O extends unknown
	? (O extends { strategy: "throttled"; }
		? Op.Manager<
			Args,
			| E
			| (O extends { timeout?: infer T; }
				? ([NonNullable<T>] extends [never] ? never : NonNullable<T> extends { onTimeout: () => infer ET; } ? ET : never)
				: never),
			A,
			| (true extends ("trailing" extends keyof O ? O["trailing"] : never)
				? Op.ThrottledTrailingState<
					| E
					| (O extends { timeout?: infer T; } ? ([NonNullable<T>] extends [never] ? never
							: NonNullable<T> extends { onTimeout: () => infer ET; } ? ET
							: never)
						: never),
					A
				>
				: never)
			| (O extends { trailing: true; } ? never
				: Op.ThrottledState<
					| E
					| (O extends { timeout?: infer T; } ? ([NonNullable<T>] extends [never] ? never
							: NonNullable<T> extends { onTimeout: () => infer ET; } ? ET
							: never)
						: never),
					A
				>)
			| (O extends { retry?: infer R; }
				? ([NonNullable<R>] extends [never] ? never : NonNullable<R> extends RetryPolicy<E> ? Op.Retrying<E> : never)
				: never)
		>
		: O extends { strategy: "debounced"; }
			? Op.Manager<
				Args,
				| E
				| (O extends { timeout?: infer T; }
					? ([NonNullable<T>] extends [never] ? never : NonNullable<T> extends { onTimeout: () => infer ET; } ? ET : never)
					: never),
				A,
				| Op.DebouncedState<
					| E
					| (O extends { timeout?: infer T; }
						? ([NonNullable<T>] extends [never] ? never : NonNullable<T> extends { onTimeout: () => infer ET; } ? ET : never)
						: never),
					A
				>
				| (O extends { retry?: infer R; }
					? ([NonNullable<R>] extends [never] ? never : NonNullable<R> extends RetryPolicy<E> ? Op.Retrying<E> : never)
					: never)
			>
		: O extends { strategy: "concurrent"; }
			? Op.Manager<
				Args,
				| E
				| (O extends { timeout?: infer T; }
					? ([NonNullable<T>] extends [never] ? never : NonNullable<T> extends { onTimeout: () => infer ET; } ? ET : never)
					: never),
				A,
				| (Extract<("overflow" extends keyof O ? O["overflow"] : undefined), "queue"> extends never ? never
					: Op.ConcurrentQueueState<
						| E
						| (O extends { timeout?: infer T; }
							? ([NonNullable<T>] extends [never] ? never : NonNullable<T> extends { onTimeout: () => infer ET; } ? ET : never)
							: never),
						A
					>)
				| (Extract<("overflow" extends keyof O ? O["overflow"] : undefined), "drop" | undefined> extends never ? never
					: Op.ConcurrentDropState<
						| E
						| (O extends { timeout?: infer T; } ? ([NonNullable<T>] extends [never] ? never
								: NonNullable<T> extends { onTimeout: () => infer ET; } ? ET
								: never)
							: never),
						A
					>)
				| (O extends { retry?: infer R; }
					? ([NonNullable<R>] extends [never] ? never : NonNullable<R> extends RetryPolicy<E> ? Op.Retrying<E> : never)
					: never)
			>
		: O extends { strategy: "keyed"; }
			? Op.KeyedManager<
				Args,
				("keyBy" extends keyof O ? undefined extends O["keyBy"] ?
							| (Args extends readonly [infer First, ...unknown[]] ? First : unknown)
							| ([NonNullable<O["keyBy"]>] extends [never] ? never
								: NonNullable<O["keyBy"]> extends ((...args: Args) => infer R) ? R
								: never)
					: ([NonNullable<O["keyBy"]>] extends [never] ? never
						: NonNullable<O["keyBy"]> extends ((...args: Args) => infer R) ? R
						: never) extends never ? (Args extends readonly [infer First, ...unknown[]] ? First
							: unknown)
					: ([NonNullable<O["keyBy"]>] extends [never] ? never
						: NonNullable<O["keyBy"]> extends ((...args: Args) => infer R) ? R
						: never)
					: Args extends readonly [infer First, ...unknown[]] ? First
					: unknown),
				| E
				| (O extends { timeout?: infer T; } ? ([NonNullable<T>] extends [never] ? never
						: NonNullable<T> extends { onTimeout: () => infer ET; } ? ET
						: never)
					: never),
				| (Extract<("perKey" extends keyof O ? O["perKey"] : undefined), "restartable"> extends never ? never
					: Op.KeyedRestartablePerKey<
						| E
						| (O extends { timeout?: infer T; } ? ([NonNullable<T>] extends [never] ? never
								: NonNullable<T> extends { onTimeout: () => infer ET; } ? ET
								: never)
							: never),
						A
					>)
				| (Extract<("perKey" extends keyof O ? O["perKey"] : undefined), "exclusive" | undefined> extends never ? never
					: Op.KeyedExclusivePerKey<
						| E
						| (O extends { timeout?: infer T; } ? ([NonNullable<T>] extends [never] ? never
								: NonNullable<T> extends { onTimeout: () => infer ET; } ? ET
								: never)
							: never),
						A
					>)
				| (O extends { retry?: infer R; }
					? ([NonNullable<R>] extends [never] ? never : NonNullable<R> extends RetryPolicy<E> ? Op.Retrying<E> : never)
					: never)
			>
		: O extends { strategy: "once"; }
			? Op.Manager<
				Args,
				| E
				| (O extends { timeout?: infer T; }
					? ([NonNullable<T>] extends [never] ? never : NonNullable<T> extends { onTimeout: () => infer ET; } ? ET : never)
					: never),
				A,
				| Op.OnceState<
					| E
					| (O extends { timeout?: infer T; }
						? ([NonNullable<T>] extends [never] ? never : NonNullable<T> extends { onTimeout: () => infer ET; } ? ET : never)
						: never),
					A
				>
				| (O extends { retry?: infer R; }
					? ([NonNullable<R>] extends [never] ? never : NonNullable<R> extends RetryPolicy<E> ? Op.Retrying<E> : never)
					: never)
			>
		: O extends { strategy: "restartable"; }
			? Op.Manager<
				Args,
				| E
				| (O extends { timeout?: infer T; }
					? ([NonNullable<T>] extends [never] ? never : NonNullable<T> extends { onTimeout: () => infer ET; } ? ET : never)
					: never),
				A,
				| Op.RestartableState<
					| E
					| (O extends { timeout?: infer T; }
						? ([NonNullable<T>] extends [never] ? never : NonNullable<T> extends { onTimeout: () => infer ET; } ? ET : never)
						: never),
					A
				>
				| (O extends { retry?: infer R; }
					? ([NonNullable<R>] extends [never] ? never : NonNullable<R> extends RetryPolicy<E> ? Op.Retrying<E> : never)
					: never)
			>
		: O extends { strategy: "exclusive"; }
			? Op.Manager<
				Args,
				| E
				| (O extends { timeout?: infer T; }
					? ([NonNullable<T>] extends [never] ? never : NonNullable<T> extends { onTimeout: () => infer ET; } ? ET : never)
					: never),
				A,
				| Op.ExclusiveState<
					| E
					| (O extends { timeout?: infer T; }
						? ([NonNullable<T>] extends [never] ? never : NonNullable<T> extends { onTimeout: () => infer ET; } ? ET : never)
						: never),
					A
				>
				| (O extends { retry?: infer R; }
					? ([NonNullable<R>] extends [never] ? never : NonNullable<R> extends RetryPolicy<E> ? Op.Retrying<E> : never)
					: never)
			>
		: O extends { strategy: "queue"; }
			? Op.Manager<
				Args,
				| E
				| (O extends { timeout?: infer T; }
					? ([NonNullable<T>] extends [never] ? never : NonNullable<T> extends { onTimeout: () => infer ET; } ? ET : never)
					: never),
				A,
				| Op.QueueState<
					| E
					| (O extends { timeout?: infer T; }
						? ([NonNullable<T>] extends [never] ? never : NonNullable<T> extends { onTimeout: () => infer ET; } ? ET : never)
						: never),
					A
				>
				| ("replace-last" extends ("overflow" extends keyof O ? O["overflow"] : never) ? Op.EvictedNil : never)
				| ([NonNullable<("dedupe" extends keyof O ? O["dedupe"] : never)>] extends [never] ? never : Op.DroppedNil)
				| ([Extract<("maxSize" extends keyof O ? O["maxSize"] : never), number>] extends [never] ? never
					: [("overflow" extends keyof O ? O["overflow"] : never)] extends [never] ? Op.DroppedNil
					: "drop" extends ("overflow" extends keyof O ? O["overflow"] : never) ? Op.DroppedNil
					: undefined extends ("overflow" extends keyof O ? O["overflow"] : never) ? Op.DroppedNil
					: never)
				| (O extends { retry?: infer R; }
					? ([NonNullable<R>] extends [never] ? never : NonNullable<R> extends RetryPolicy<E> ? Op.Retrying<E> : never)
					: never)
			>
		: O extends { strategy: "buffered"; }
			? Op.Manager<
				Args,
				| E
				| (O extends { timeout?: infer T; }
					? ([NonNullable<T>] extends [never] ? never : NonNullable<T> extends { onTimeout: () => infer ET; } ? ET : never)
					: never),
				A,
				| Op.BufferedState<
					| E
					| (O extends { timeout?: infer T; }
						? ([NonNullable<T>] extends [never] ? never : NonNullable<T> extends { onTimeout: () => infer ET; } ? ET : never)
						: never),
					A
				>
				| (O extends { retry?: infer R; }
					? ([NonNullable<R>] extends [never] ? never : NonNullable<R> extends RetryPolicy<E> ? Op.Retrying<E> : never)
					: never)
			>
		: never)
	: never;
function interpretFn<Args extends readonly unknown[], E, A>(
	op: Op<Args, E, A>,
	options: {
		readonly id?: string;
		strategy:
			| "once"
			| "restartable"
			| "exclusive"
			| "queue"
			| "buffered"
			| "debounced"
			| "throttled"
			| "concurrent"
			| "keyed";
		duration?: Duration;
		trailing?: boolean;
		leading?: boolean;
		maxWait?: Duration;
		concurrency?: number;
		overflow?: "queue" | "drop" | "replace-last";
		keyBy?: (...args: Args) => unknown;
		perKey?: "exclusive" | "restartable";
		maxSize?: number;
		dedupe?: Equality<Args>;
		cooldown?: Duration;
		minInterval?: Duration;
		retry?: RetryPolicy<E>;
		timeout?: TimeoutPolicy<any>;
	},
): unknown {
	const { strategy, retry: retryOptions, timeout: timeoutOptions, id } = options;
	switch (strategy) {
		case "once": {
			return makeOnce(op, retryOptions, timeoutOptions, id);
		}
		case "restartable": {
			return makeRestartable(op, options.minInterval, retryOptions, timeoutOptions, id);
		}
		case "exclusive": {
			return makeExclusive(op, options.cooldown, retryOptions, timeoutOptions, id);
		}
		case "queue": {
			return makeQueue(
				op,
				options.maxSize,
				options.overflow as "drop" | "replace-last" | undefined,
				options.concurrency,
				options.dedupe,
				retryOptions,
				timeoutOptions,
				id,
			);
		}
		case "buffered": {
			return makeBuffered(op, options.maxSize, retryOptions, timeoutOptions, id);
		}
		case "debounced": {
			return makeDebounced(
				op,
				options.duration!,
				options.leading ?? false,
				options.maxWait,
				retryOptions,
				timeoutOptions,
				id,
			);
		}
		case "throttled": {
			return makeThrottled(op, options.duration!, options.trailing ?? false, retryOptions, timeoutOptions, id);
		}
		case "concurrent": {
			return makeConcurrent(
				op,
				options.concurrency ?? 1,
				options.overflow as "queue" | "drop" ?? "drop",
				retryOptions,
				timeoutOptions,
				id,
			);
		}
		case "keyed": {
			return makeKeyed(
				op,
				(options.keyBy ?? ((...args: Args) => args[0])) as (...args: Args) => unknown,
				options.perKey ?? "exclusive",
				retryOptions,
				timeoutOptions,
				id,
			);
		}
	}
}

const matchOutcomeCases =
	<E, A, B>(cases: { ok: (value: A) => B; err: (error: E) => B; nil: (reason: Op.NilReason) => B; }) =>
	(outcome: Op.Outcome<E, A>): B => {
		if (outcome.kind === "OpOk") {
			return cases.ok(outcome.value);
		}
		if (outcome.kind === "OpErr") {
			return cases.err(outcome.error);
		}
		return cases.nil(outcome.reason);
	};

// Handlers that cannot share one return type — an async branch beside a sync one, or an input
// that is a choice between variant-only outcomes — infer each handler on its own and widen to the
// union of their returns. The channels come from the whole input, not from one branch.
// Each handler return is inferred through `const`, so object-literal discriminants survive, then
// normalized so arrays stay mutable and top-level primitive literals widen.
// The input type leads the parameter list, so an explicit `<E, A, B>` call fails this overload's
// constraint and resolves on the shared-return overload below.
function matchOutcome<S extends Op.Outcome<unknown, unknown>, const B1, const B2, const B3>(
	cases: {
		ok: (value: S extends { readonly kind: "OpOk"; } & { readonly value: infer V; } ? V : never) => B1;
		err: (error: S extends { readonly kind: "OpErr"; } & { readonly error: infer E; } ? E : never) => B2;
		nil: (reason: Op.NilReason) => B3;
	},
): (outcome: S) => MatchReturn<[B1, B2, B3]>;
// Standalone mappers carry their channel types on annotated handler parameters, so infer each
// channel and each return from the cases object instead of trying to reverse-infer the source.
function matchOutcome<E, A, const B1, const B2, const B3>(
	cases: { ok: (value: A) => B1; err: (error: E) => B2; nil: (reason: Op.NilReason) => B3; },
): (outcome: Op.Outcome<E, A>) => MatchReturn<[B1, B2, B3]>;
function matchOutcome<E, A, const B>(
	cases: { ok: (value: A) => B; err: (error: E) => B; nil: (reason: Op.NilReason) => B; },
): (outcome: Op.Outcome<E, A>) => MatchReturn<[B]>;
function matchOutcome(cases: any): any {
	return matchOutcomeCases(cases);
}

function matchValueOutcome<S extends Op.Outcome<unknown, unknown>, const B1, const B2, const B3>(
	outcome: S,
	cases: {
		ok: (value: S extends { readonly kind: "OpOk"; } & { readonly value: infer V; } ? V : never) => B1;
		err: (error: S extends { readonly kind: "OpErr"; } & { readonly error: infer E; } ? E : never) => B2;
		nil: (reason: Op.NilReason) => B3;
	},
): MatchReturn<[B1, B2, B3]>;
function matchValueOutcome(outcome: Op.Outcome<any, any>, cases: any): any {
	return matchOutcomeCases(cases)(outcome);
}

const OpOutcome = {
	make: {
		/**
		 * Creates an Ok outcome with the given value.
		 *
		 * @see {@link Op | Op.Outcome.make.err} to create an Err outcome.
		 * @see {@link Op | Op.Outcome.make.nil} to create a Nil outcome.
		 *
		 * @example
		 * ```ts
		 * Op.Outcome.make.ok(42); // { kind: "OpOk", value: 42 }
		 * ```
		 */
		ok: makeOk,

		/**
		 * Creates an Err outcome with the given error.
		 *
		 * @see {@link Op | Op.Outcome.make.ok} to create an Ok outcome.
		 * @see {@link Op | Op.Outcome.make.nil} to create a Nil outcome.
		 *
		 * @example
		 * ```ts
		 * Op.Outcome.make.err("Something went wrong"); // { kind: "OpErr", error: "Something went wrong" }
		 * ```
		 */
		err: makeErr,

		/**
		 * Creates a Nil outcome with the given cancellation or drop reason.
		 *
		 * @see {@link Op | Op.Outcome.make.ok} to create an Ok outcome.
		 * @see {@link Op | Op.Outcome.make.err} to create an Err outcome.
		 *
		 * @example
		 * ```ts
		 * Op.Outcome.make.nil("aborted"); // { kind: "OpNil", reason: "aborted" }
		 * ```
		 */
		nil: makeNil,
	},

	is: {
		/**
		 * Type guard that checks if an Op state or outcome is Ok.
		 *
		 * @see {@link Op | Op.Outcome.is.err} to check if an outcome or state is Err.
		 * @see {@link Op | Op.Outcome.is.nil} to check if an outcome or state is Nil.
		 *
		 * @example
		 * ```ts
		 * if (Op.Outcome.is.ok(outcome)) {
		 *   render(outcome.value);
		 * }
		 * ```
		 */
		ok: isOk,

		/**
		 * Type guard that checks if an Op state or outcome is Err.
		 *
		 * @see {@link Op | Op.Outcome.is.ok} to check if an outcome or state is Ok.
		 * @see {@link Op | Op.Outcome.is.nil} to check if an outcome or state is Nil.
		 *
		 * @example
		 * ```ts
		 * if (Op.Outcome.is.err(outcome)) {
		 *   showError(outcome.error);
		 * }
		 * ```
		 */
		err: isErr,

		/**
		 * Type guard that checks if an Op state or outcome is Nil.
		 *
		 * @see {@link Op | Op.Outcome.is.ok} to check if an outcome or state is Ok.
		 * @see {@link Op | Op.Outcome.is.err} to check if an outcome or state is Err.
		 *
		 * @example
		 * ```ts
		 * if (Op.Outcome.is.nil(outcome)) {
		 *   console.log("Skipped due to:", outcome.reason);
		 * }
		 * ```
		 */
		nil: isNil,
	},

	/**
	 * Matches on an Op outcome by providing handlers for each variant.
	 *
	 * The curried form infers payload types inside `pipe`; a standalone curried mapper requires
	 * annotated handler parameters. Handlers that return unrelated types — an async branch beside
	 * a sync one, for example — widen to the union of their returns; an explicit `<E, A, B>` call
	 * instead shares one return type `B` across every handler.
	 *
	 * @see {@link Op | Op.Outcome.matchValue} to dispatch on a value directly and return the union of
	 * handler returns.
	 *
	 * @example
	 * ```ts
	 * pipe(
	 *   outcome,
	 *   Op.Outcome.match({
	 *     ok: (value) => `Value: ${value}`,
	 *     err: (error) => `Error: ${error}`,
	 *     nil: (reason) => `Cancelled: ${reason}`,
	 *   }),
	 * );
	 * ```
	 */
	match: matchOutcome,

	/**
	 * Dispatches on an Op outcome directly, returning the union of handler returns.
	 *
	 * Unlike {@link Op | Op.Outcome.match}, handlers do not need to agree on one return type — unrelated
	 * handler returns widen to their union. Prefer this form for direct elimination outside
	 * pipelines (render bodies, one-off branches); use {@link Op | Op.Outcome.match} inside `pipe`.
	 *
	 * @example
	 * ```ts
	 * const unwrapped = Op.Outcome.matchValue(outcome, {
	 *   ok: (value) => value,
	 *   err: (error) => error,
	 *   nil: (reason) => reason,
	 * }); // union of handler returns
	 * ```
	 */
	matchValue: matchValueOutcome,

	/**
	 * Returns the value if Ok, otherwise executes the fallback function and returns its result.
	 *
	 * @example
	 * ```ts
	 * pipe(outcome, Op.Outcome.getOrElse(() => defaultValue));
	 * ```
	 */
	getOrElse: <B>(fallback: () => B) => <E = never, A = never>(outcome: Op.Outcome<E, A>): A | B =>
		outcome.kind === "OpOk" ? outcome.value : fallback(),

	/**
	 * Transforms the value inside an Ok outcome using the provided function.
	 *
	 * @see {@link Op | Op.Outcome.chain} to sequence operations that themselves return an Op.Outcome.
	 * @see {@link Op | Op.Outcome.mapError} to transform the error inside an Err outcome.
	 *
	 * @example
	 * ```ts
	 * pipe(outcome, Op.Outcome.map((x) => x * 2));
	 * ```
	 */
	map: <A, B>(transform: (value: A) => B) => <E = never>(outcome: Op.Outcome<E, A>): Op.Outcome<E, B> =>
		outcome.kind === "OpOk" ? makeOk(transform(outcome.value)) : outcome as Op.Outcome<E, B>,

	/**
	 * Transforms the error inside an Err outcome using the provided function.
	 *
	 * @see {@link Op | Op.Outcome.map} to transform the value inside an Ok outcome.
	 *
	 * @example
	 * ```ts
	 * pipe(outcome, Op.Outcome.mapError((err) => new CustomError(err)));
	 * ```
	 */
	mapError: <E, F>(transform: (error: E) => F) => <A = never>(outcome: Op.Outcome<E, A>): Op.Outcome<F, A> =>
		outcome.kind === "OpErr" ? makeErr(transform(outcome.error)) : outcome as Op.Outcome<F, A>,

	/**
	 * Sequences an operation that produces an Op.Outcome if the current outcome is Ok.
	 *
	 * @see {@link Op | Op.Outcome.map} to transform the inner value without returning a new Op.Outcome.
	 *
	 * @example
	 * ```ts
	 * pipe(outcome, Op.Outcome.chain((val) => validate(val)));
	 * ```
	 */
	chain:
		<A, B = never, E2 = never>(transform: (value: A) => Op.Outcome<E2, B>) =>
		<E1 = never>(outcome: Op.Outcome<E1, A>): Op.Outcome<E1 | E2, B> =>
			outcome.kind === "OpOk" ? transform(outcome.value) : outcome as Op.Outcome<E1 | E2, B>,

	/**
	 * Executes a side effect if the outcome is Ok and returns the original outcome unchanged.
	 *
	 * @see {@link Op | Op.Outcome.tapError} to execute a side effect on Err outcomes.
	 *
	 * @example
	 * ```ts
	 * pipe(outcome, Op.Outcome.tap((val) => console.log(val)));
	 * ```
	 */
	tap: <A>(sideEffect: (value: A) => void) => <E = never>(outcome: Op.Outcome<E, A>): Op.Outcome<E, A> => {
		if (outcome.kind === "OpOk") {
			sideEffect(outcome.value);
		}
		return outcome;
	},

	/**
	 * Executes a side effect if the outcome is Err and returns the original outcome unchanged.
	 *
	 * @see {@link Op | Op.Outcome.tap} to execute a side effect on Ok outcomes.
	 *
	 * @example
	 * ```ts
	 * pipe(outcome, Op.Outcome.tapError((err) => console.error(err)));
	 * ```
	 */
	tapError: <E>(sideEffect: (error: E) => void) => <A = never>(outcome: Op.Outcome<E, A>): Op.Outcome<E, A> => {
		if (outcome.kind === "OpErr") {
			sideEffect(outcome.error);
		}
		return outcome;
	},

	/**
	 * Recovers from an Err outcome by applying a recovery function that returns a new Op.Outcome.
	 * Only the error channel changes; the success type passes through.
	 *
	 * @example
	 * ```ts
	 * pipe(outcome, Op.Outcome.recover((err) => Op.Outcome.make.ok(fallbackValue)));
	 * ```
	 */
	recover:
		<E1, B = never, E2 = never>(handler: (error: E1) => Op.Outcome<E2, B>) =>
		<A = never>(outcome: Op.Outcome<E1, A>): Op.Outcome<E2, A | B> =>
			outcome.kind === "OpErr" ? handler(outcome.error) : outcome as Op.Outcome<E2, A | B>,

	to: {
		/**
		 * Converts an Op.Outcome to a Result.
		 *
		 * @see {@link Op | Op.Outcome.to.Maybe} to convert an outcome to a Maybe.
		 * @see {@link Op | Op.Outcome.from.Result} to create an outcome from a Result.
		 *
		 * @example
		 * ```ts
		 * pipe(outcome, Op.Outcome.to.Result((reason) => new Error(`Skipped: ${reason}`)));
		 * ```
		 */
		Result:
			<const E2>(onNil: (reason: Op.NilReason) => E2) =>
			<E1 = never, A = never>(outcome: Op.Outcome<E1, A>): CoreResult<E1 | E2, A> => {
				if (outcome.kind === "OpOk") {
					return CoreResult.make.ok(outcome.value);
				}
				if (outcome.kind === "OpErr") {
					return CoreResult.make.err(outcome.error);
				}
				return CoreResult.make.err(onNil(outcome.reason));
			},

		/**
		 * Converts an Op.Outcome to a Maybe, mapping Ok to Some and both Err and Nil to None.
		 *
		 * @see {@link Op | Op.Outcome.to.Result} to convert an outcome to a Result.
		 * @see {@link Op | Op.Outcome.from.Maybe} to create an outcome from a Maybe.
		 *
		 * @example
		 * ```ts
		 * pipe(outcome, Op.Outcome.to.Maybe);
		 * ```
		 */
		Maybe: <E = never, A = never>(outcome: Op.Outcome<E, A>): CoreMaybe<A> =>
			outcome.kind === "OpOk" ? CoreMaybe.make.some(outcome.value) : CoreMaybe.make.none(),
	},

	from: {
		/**
		 * Creates an Op.Outcome from a Result, mapping Ok to OpOk and Err to OpErr.
		 *
		 * @see {@link Op | Op.Outcome.to.Result} to convert an outcome to a Result.
		 *
		 * @example
		 * ```ts
		 * const outcome = Op.Outcome.from.Result(Result.make.ok(42));
		 * // { kind: "OpOk", value: 42 }
		 * ```
		 */
		Result: <E, A>(result: CoreResult<E, A>): Op.Outcome<E, A> =>
			result.kind === "Ok" ? makeOk(result.value) : makeErr(result.error),

		/**
		 * Creates an Op.Outcome from a Maybe, mapping Some to OpOk and None to OpNil.
		 *
		 * @param maybe The Maybe to convert.
		 * @param onNone Optional callback returning the cancellation or drop reason (defaults to "dropped").
		 *
		 * @see {@link Op | Op.Outcome.to.Maybe} to convert an outcome to a Maybe.
		 *
		 * @example
		 * ```ts
		 * const outcome = Op.Outcome.from.Maybe(Maybe.make.some(42));
		 * // { kind: "OpOk", value: 42 }
		 *
		 * const dropped = Op.Outcome.from.Maybe(Maybe.make.none(), () => "aborted");
		 * // { kind: "OpNil", reason: "aborted" }
		 * ```
		 */
		Maybe: <A>(maybe: CoreMaybe<A>, onNone?: () => Op.NilReason): Op.Outcome<never, A> =>
			maybe.kind === "Some" ? makeOk(maybe.value) : makeNil(onNone ? onNone() : "dropped"),
	},
};

function makeFn<Args extends readonly unknown[], E = never, A = never>(
	task: (...args: Args) => Task.Result<E, A>,
	options?: { readonly id?: string; },
): Op<Args, E, A>;
function makeFn(
	task: (...args: readonly unknown[]) => Task.Result<unknown, unknown>,
	options?: { readonly id?: string; },
): unknown {
	return {
		...(options?.id !== undefined ? { id: options.id } : {}),
		[Symbol.toStringTag]: options?.id !== undefined ? `Op(${options.id})` : "Op",
		[OP_FACTORY]: (args: readonly unknown[], signal: AbortSignal) =>
			task(...args)(signal) as Deferred<CoreResult<unknown, unknown> | null>,
	};
}

export const Op = {
	is: {
		/**
		 * Type guard that checks if an Op state is Idle.
		 *
		 * @see {@link Op | Op.is.pending} to check if an Op is actively executing.
		 * @see {@link Op | Op.is.settled} to check if an Op has completed execution.
		 *
		 * @example
		 * ```ts
		 * if (Op.is.idle(manager.state)) {
		 *   console.log("Ready to execute");
		 * }
		 * ```
		 */
		idle: isIdle,

		/**
		 * Type guard that checks if an Op state is Pending (actively executing).
		 *
		 * @see {@link Op | Op.is.idle} to check if an Op is waiting to execute.
		 * @see {@link Op | Op.is.settled} to check if an Op has completed execution.
		 *
		 * @example
		 * ```ts
		 * if (Op.is.pending(manager.state)) {
		 *   showSpinner();
		 * }
		 * ```
		 */
		pending: isPending,

		/**
		 * Type guard that checks if an Op state is Queued (waiting in a concurrency queue).
		 *
		 * @see {@link Op | Op.is.pending} to check if an Op is actively executing.
		 *
		 * @example
		 * ```ts
		 * if (Op.is.queued(manager.state)) {
		 *   console.log("Position in queue:", manager.state.position);
		 * }
		 * ```
		 */
		queued: isQueued,

		/**
		 * Type guard that checks if an Op state is Retrying after a failure.
		 *
		 * A manager created without a `retry` policy never enters `Retrying`, so calling this guard
		 * on such a manager's state narrows the branch to `never`; guard only managers configured
		 * with a retry policy.
		 *
		 * @see {@link Op | Op.is.pending} to check if an Op is actively executing.
		 *
		 * @example
		 * ```ts
		 * if (Op.is.retrying(manager.state)) {
		 *   console.log("Retry attempt:", manager.state.attempt);
		 * }
		 * ```
		 */
		retrying: isRetrying,

		/**
		 * Type guard that checks if an Op state has settled into an outcome (Ok, Err, or Nil).
		 *
		 * @see {@link Op | Op.is.pending} to check if an Op is actively executing.
		 * @see {@link Op | Op.is.idle} to check if an Op has not yet run.
		 *
		 * @example
		 * ```ts
		 * if (Op.is.settled(manager.state)) {
		 *   console.log("Operation completed with outcome:", manager.state.kind);
		 * }
		 * ```
		 */
		settled: isSettled,
	},

	/**
	 * Turns a task factory into an operation blueprint.
	 *
	 * The factory receives the arguments passed to `manager.run(...)` and returns a
	 * `Task.Result`, so the error channel is already typed before `Op` sees it. Map raw
	 * promises at the boundary with `Task.Result.tryCatch`; `Op` never inspects thrown values.
	 *
	 * Under a retry policy the factory runs once per attempt; state captured inside the factory
	 * is recreated on every retry, so per-attempt state belongs inside the task it returns.
	 *
	 * @see {@link Op.interpret} to attach a concurrency strategy to the blueprint.
	 *
	 * @example
	 * ```ts
	 * const fetchUser = Op.make((id: string) =>
	 *   Task.Result.tryCatch(
	 *     (signal) => fetch(`/users/${id}`, { signal }).then((r) => r.json() as Promise<User>),
	 *     { onError: (error): ApiError => new ApiError(String(error)) },
	 *   )
	 * );
	 * ```
	 */
	make: makeFn,

	/**
	 * Subscribes to an Op manager and executes a side-effect whenever the manager emits an Ok outcome.
	 * Returns an unsubscribe callback. A new subscriber receives the manager's current state
	 * synchronously, so wiring to a manager that is already settled `Ok` runs the side effect
	 * once immediately.
	 *
	 * @example
	 * ```ts
	 * const unsubscribe = Op.wire(userManager, (user) => analyticsManager.run(user.id));
	 * ```
	 */
	wire: <Args extends readonly unknown[], E, A, S extends Op.State<E, A>>(
		source: Op.Manager<Args, E, A, S>,
		sideEffect: (value: A) => void,
	): () => void =>
		source.subscribe((state) => {
			if (isOk(state)) {
				sideEffect(state.value);
			}
		}),

	/**
	 * Creates a manager that runs an operation using the selected concurrency strategy.
	 *
	 * @see {@link Op.make} to construct an Op blueprint.
	 *
	 * @example
	 * ```ts
	 * const manager = Op.interpret(fetchUser, { strategy: "restartable" });
	 * ```
	 */
	interpret: interpretFn,

	/**
	 * Settled outcome value constructors, type guards, eliminators, and combinators.
	 */
	Outcome: OpOutcome,
};

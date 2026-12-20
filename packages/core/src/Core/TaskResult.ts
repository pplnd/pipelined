import type { MatchReturn } from "../internal/InternalTypes";
import { toOptionalTimerMs, toPositiveInteger } from "../internal/Numbers.ts";
import { normalizeBudgetMs, shouldStopRetrying } from "../internal/RetryBudget.ts";
import { scheduleTimer } from "../internal/timers.ts";
import { waitForDelay } from "../internal/waitForDelay.ts";
import { Duration } from "../Types/Duration.ts";
import type { RetryPolicy } from "../Types/RetryPolicy.ts";
import type { TimeoutPolicy } from "../Types/TimeoutPolicy.ts";
import { Aborted } from "./Aborted.ts";
import { Deferred } from "./Deferred.ts";
import { type Maybe, Maybe as CoreMaybe } from "./Maybe.ts";
import type { Predicate } from "./Predicate.ts";
import type { Refinement } from "./Refinement.ts";
import { type Result, Result as CoreResult } from "./Result.ts";
import { Task } from "./Task.ts";

const makeOk = <A>(value: A): Task.Result<never, A> => Task.make(CoreResult.make.ok(value));
const makeErr = <const E>(error: E): Task.Result<E, never> => Task.make(CoreResult.make.err(error));

// Infer the callback channel from every possible upstream task, not from one branch. A conditional
// between an Ok-only and an Err-only task carries both channels, and reading only one would make
// the valid callback input disappear.
const mapTaskResult =
	<A, B, S extends Task.Result<unknown, unknown> = Task.Result<unknown, unknown>>(
		transform: (
			value:
				& A
				& (S extends infer InferredItem
					? (InferredItem extends Task<infer TaskResultPayload>
						? (TaskResultPayload extends { readonly kind: "Ok"; } & { readonly value: infer TaskResultValue; }
							? TaskResultValue
							: never)
						: never)
					: never),
		) => B,
	) =>
	<E = never>(
		task:
			& S
			& Task.Result<
				E,
				NoInfer<
					& A
					& (S extends infer InferredItem
						? (InferredItem extends Task<infer TaskResultPayload>
							? (TaskResultPayload extends { readonly kind: "Ok"; } & { readonly value: infer TaskResultValue; }
								? TaskResultValue
								: never)
							: never)
						: never)
				>
			>,
	): Task.Result<E, B> =>
		Task.map(
			CoreResult.map<
				& A
				& (S extends infer InferredItem
					? (InferredItem extends Task<infer TaskResultPayload>
						? (TaskResultPayload extends { readonly kind: "Ok"; } & { readonly value: infer TaskResultValue; }
							? TaskResultValue
							: never)
						: never)
					: never),
				B
			>(transform),
		)(task);

// Infer the callback from every possible upstream task in a pipeline. A separately
// stored callback can still specify its own input before the task is available.
const chainTaskResult =
	<A, T extends Task.Result<unknown, unknown>, S extends Task.Result<unknown, unknown> = Task.Result<unknown, unknown>>(
		transform: (
			value:
				& A
				& (S extends infer InferredItem
					? (InferredItem extends Task<infer TaskResultPayload>
						? (TaskResultPayload extends { readonly kind: "Ok"; } & { readonly value: infer TaskResultValue; }
							? TaskResultValue
							: never)
						: never)
					: never),
		) => T,
	) =>
	<E1 = never>(
		task:
			& S
			& Task.Result<
				E1,
				NoInfer<
					& A
					& (S extends infer InferredItem
						? (InferredItem extends Task<infer TaskResultPayload>
							? (TaskResultPayload extends { readonly kind: "Ok"; } & { readonly value: infer TaskResultValue; }
								? TaskResultValue
								: never)
							: never)
						: never)
				>
			>,
	): Task.Result<
		| E1
		| (T extends infer InferredItem
			? (InferredItem extends Task<infer TaskResultPayload>
				? (TaskResultPayload extends { readonly kind: "Err"; } & { readonly error: infer TaskResultError; }
					? TaskResultError
					: never)
				: never)
			: never),
		(T extends infer InferredItem
			? (InferredItem extends Task<infer TaskResultPayload>
				? (TaskResultPayload extends { readonly kind: "Ok"; } & { readonly value: infer TaskResultValue; } ? TaskResultValue
					: never)
				: never)
			: never)
	> =>
		Task.chain<
			Result<
				E1,
				& A
				& (S extends infer InferredItem
					? (InferredItem extends Task<infer TaskResultPayload>
						? (TaskResultPayload extends { readonly kind: "Ok"; } & { readonly value: infer TaskResultValue; }
							? TaskResultValue
							: never)
						: never)
					: never)
			>,
			Task.Result<
				| E1
				| (T extends infer InferredItem
					? (InferredItem extends Task<infer TaskResultPayload>
						? (TaskResultPayload extends { readonly kind: "Err"; } & { readonly error: infer TaskResultError; }
							? TaskResultError
							: never)
						: never)
					: never),
				(T extends infer InferredItem
					? (InferredItem extends Task<infer TaskResultPayload>
						? (TaskResultPayload extends { readonly kind: "Ok"; } & { readonly value: infer TaskResultValue; }
							? TaskResultValue
							: never)
						: never)
					: never)
			>
		>((result) =>
			CoreResult.is.ok(result)
				? transform(result.value) as Task.Result<
					| E1
					| (T extends infer InferredItem
						? (InferredItem extends Task<infer TaskResultPayload>
							? (TaskResultPayload extends { readonly kind: "Err"; } & { readonly error: infer TaskResultError; }
								? TaskResultError
								: never)
							: never)
						: never),
					(T extends infer InferredItem
						? (InferredItem extends Task<infer TaskResultPayload>
							? (TaskResultPayload extends { readonly kind: "Ok"; } & { readonly value: infer TaskResultValue; }
								? TaskResultValue
								: never)
							: never)
						: never)
				>
				: Task.make(
					CoreResult.make.err(result.error) as Result<
						| E1
						| (T extends infer InferredItem
							? (InferredItem extends Task<infer TaskResultPayload>
								? (TaskResultPayload extends { readonly kind: "Err"; } & { readonly error: infer TaskResultError; }
									? TaskResultError
									: never)
								: never)
							: never),
						(T extends infer InferredItem
							? (InferredItem extends Task<infer TaskResultPayload>
								? (TaskResultPayload extends { readonly kind: "Ok"; } & { readonly value: infer TaskResultValue; }
									? TaskResultValue
									: never)
								: never)
							: never)
					>,
				)
		)(task);

const matchTaskResultCases =
	<E, A, const B>(cases: { err: (error: E) => B; ok: (value: A) => B; }) =>
	(task: Task.Result<E, A>): Task<Awaited<MatchReturn<[B]>>> => Task.map(CoreResult.match<E, A, B>(cases))(task);

// Handlers that cannot share one return type — an async branch beside a sync one, or a choice
// between an Ok-only and an Err-only task — infer each handler on its own and widen to the union
// of their resolved returns. The channels come from the whole input task, so both handlers see
// every branch. The input type leads the parameter list, so an explicit `<E, A, B>` call fails
// this overload's constraint and resolves on the shared-return overload below.
function matchTaskResult<S extends Task.Result<unknown, unknown>, const B1, const B2>(
	cases: {
		err: (
			error: S extends infer InferredItem
				? (InferredItem extends Task<infer TaskResultPayload>
					? (TaskResultPayload extends { readonly kind: "Err"; } & { readonly error: infer TaskResultError; }
						? TaskResultError
						: never)
					: never)
				: never,
		) => B1;
		ok: (
			value: S extends infer InferredItem
				? (InferredItem extends Task<infer TaskResultPayload>
					? (TaskResultPayload extends { readonly kind: "Ok"; } & { readonly value: infer TaskResultValue; }
						? TaskResultValue
						: never)
					: never)
				: never,
		) => B2;
	},
): (task: S) => Task<Awaited<MatchReturn<[B1, B2]>>>;
// Standalone mappers carry their channel types on annotated handler parameters, so infer each
// channel and each return from the cases object instead of trying to reverse-infer the source.
function matchTaskResult<E, A, const B1, const B2>(
	cases: { err: (error: E) => B1; ok: (value: A) => B2; },
): (task: Task.Result<E, A>) => Task<Awaited<MatchReturn<[B1, B2]>>>;
function matchTaskResult<E, A, const B>(
	cases: { err: (error: E) => B; ok: (value: A) => B; },
): (task: Task.Result<E, A>) => Task<Awaited<MatchReturn<[B]>>>;
function matchTaskResult(cases: any): any {
	return matchTaskResultCases(cases);
}

function matchValueTaskResult<S extends Task.Result<unknown, unknown>, const B1, const B2>(
	task: S,
	cases: {
		err: (
			error: S extends infer InferredItem
				? (InferredItem extends Task<infer TaskResultPayload>
					? (TaskResultPayload extends { readonly kind: "Err"; } & { readonly error: infer TaskResultError; }
						? TaskResultError
						: never)
					: never)
				: never,
		) => B1;
		ok: (
			value: S extends infer InferredItem
				? (InferredItem extends Task<infer TaskResultPayload>
					? (TaskResultPayload extends { readonly kind: "Ok"; } & { readonly value: infer TaskResultValue; }
						? TaskResultValue
						: never)
					: never)
				: never,
		) => B2;
	},
): Task<Awaited<MatchReturn<[B1, B2]>>>;
function matchValueTaskResult(task: Task.Result<any, any>, cases: any): any {
	return matchTaskResultCases(cases)(task);
}

export const TaskResult = {
	make: {
		/**
		 * Wraps a value in a successful Task.Result.
		 *
		 * @example
		 * ```ts
		 * const task = Task.Result.make.ok(42);
		 * const res = await task(); // Ok(42)
		 * ```
		 */
		ok: makeOk,

		/**
		 * Creates a failed Task.Result with the given error.
		 *
		 * @example
		 * ```ts
		 * const task = Task.Result.make.err("failed");
		 * const res = await task(); // Err("failed")
		 * ```
		 */
		err: makeErr,
	},

	// --- from ---
	from: {
		/**
		 * Creates a Task.Result from a nullable value.
		 * Returns Ok if the value is not null or undefined, err from onNull otherwise.
		 *
		 * @example
		 * ```ts
		 * Task.Result.from.nullable(() => "missing")(42);   // resolves to Ok(42)
		 * Task.Result.from.nullable(() => "missing")(null); // resolves to Err("missing")
		 * ```
		 */
		nullable: <const E>(onNull: () => E) => <A>(value: A | null | undefined): Task.Result<E, NonNullable<A>> => () =>
			Deferred.from.Promise(
				Promise.resolve(
					value === null || value === undefined
						? CoreResult.make.err(onNull())
						: CoreResult.make.ok(value as NonNullable<A>),
				),
			),

		/**
		 * Creates a Task.Result from a Maybe.
		 * Some becomes Ok, None becomes err from onNone.
		 *
		 * @example
		 * ```ts
		 * Task.Result.from.Maybe(() => "empty")(Maybe.make.some(42)); // resolves to Ok(42)
		 * Task.Result.from.Maybe(() => "empty")(Maybe.make.none());   // resolves to Err("empty")
		 * ```
		 */
		Maybe: <const E>(onNone: () => E) => <A = never>(maybe: Maybe<A>): Task.Result<E, A> => () =>
			Deferred.from.Promise(
				Promise.resolve(CoreMaybe.is.none(maybe) ? CoreResult.make.err(onNone()) : CoreResult.make.ok(maybe.value)),
			),

		/**
		 * Lifts a Result into a Task.Result.
		 *
		 * @example
		 * ```ts
		 * Task.Result.from.Result(Result.make.ok(42)); // resolves to Ok(42)
		 * ```
		 */
		Result: <E = never, A = never>(result: Result<E, A>): Task.Result<E, A> => Task.make(result),

		/**
		 * Lifts an infallible Task into a Task.Result with error type `never`.
		 *
		 * @example
		 * ```ts
		 * Task.Result.from.Task(Task.make(42)); // resolves to Ok(42)
		 * ```
		 */
		Task: <A>(task: Task<A>): Task.Result<never, A> => (signal?: AbortSignal) =>
			Deferred.from.Promise(Deferred.to.Promise(task(signal)).then((val) => CoreResult.make.ok(val))),
	},

	// --- to ---
	to: {
		/**
		 * Converts a Task.Result to a Task.Maybe, dropping the error value on Err.
		 *
		 * @example
		 * ```ts
		 * const taskResult = Task.Result.make.ok(42);
		 * const taskMaybe = pipe(taskResult, Task.Result.to.Maybe);
		 * ```
		 */
		Maybe: <E, A>(task: Task.Result<E, A>): Task.Maybe<A> => (signal) =>
			Deferred.from.Promise(Deferred.to.Promise(task(signal)).then(CoreResult.to.Maybe)),
	},

	/**
	 * Creates a Task.Result from a thunk returning a value or a Promise that may throw or reject.
	 * Catches any errors and transforms them using the `onError` function into an `Err`.
	 * The thunk optionally receives an `AbortSignal` forwarded from the call site.
	 *
	 * The thunk's result is assimilated by native promise resolution, so an async thunk reports the
	 * value the consumer receives.
	 *
	 * @example
	 * ```ts
	 * const loadUser = Task.Result.tryCatch(
	 *   (signal) => userStore.get("u_123", { signal }),
	 *   { onError: (e) => new DbError(e) }
	 * );
	 * ```
	 */
	tryCatch:
		<const E, A>(
			fn: (signal?: AbortSignal) => A | PromiseLike<A> | Deferred<A>,
			options: { onError: (error: unknown) => E; },
		): Task.Result<E, Awaited<A>> =>
		(signal) =>
			Deferred.from.Promise(
				globalThis.Promise.resolve().then(() => fn(signal)) // Native promise resolution unwraps the thunk's thenable before the value lands
					// inside `Ok`.
					.then((value) => CoreResult.make.ok(value as Awaited<A>)).catch((error) =>
						CoreResult.make.err(options.onError(error))
					),
			),

	/**
	 * Transforms the success value inside a Task.Result.
	 *
	 * @see {@link Task | Task.Result.chain} to sequence operations that themselves return a Task.Result.
	 * @see {@link Task | Task.Result.mapError} to transform the error value instead of the success value.
	 *
	 * @example
	 * ```ts
	 * pipe(
	 *   Task.Result.make.ok(5),
	 *   Task.Result.map(n => n * 2),
	 * ); // Task.Result resolving to Ok(10)
	 * ```
	 */
	map: mapTaskResult,

	/**
	 * Transforms the error value inside a Task.Result.
	 *
	 * @see {@link Task | Task.Result.map} to transform the success value instead of the error value.
	 *
	 * @example
	 * ```ts
	 * pipe(
	 *   Task.Result.make.err("not found"),
	 *   Task.Result.mapError(e => `Error: ${e}`),
	 * ); // Task.Result resolving to Err("Error: not found")
	 * ```
	 */
	mapError:
		<E, F, S extends Task.Result<unknown, unknown> = Task.Result<unknown, unknown>>(
			transform: (
				error:
					& E
					& (S extends infer InferredItem
						? (InferredItem extends Task<infer TaskResultPayload>
							? (TaskResultPayload extends { readonly kind: "Err"; } & { readonly error: infer TaskResultError; }
								? TaskResultError
								: never)
							: never)
						: never),
			) => F,
		) =>
		<A = never>(
			task:
				& S
				& Task.Result<
					NoInfer<
						& E
						& (S extends infer InferredItem
							? (InferredItem extends Task<infer TaskResultPayload>
								? (TaskResultPayload extends { readonly kind: "Err"; } & { readonly error: infer TaskResultError; }
									? TaskResultError
									: never)
								: never)
							: never)
					>,
					(([Task.Result<unknown, unknown>] extends [S] ? true : false) extends true ? A
						: NoInfer<
							(S extends infer InferredItem
								? (InferredItem extends Task<infer TaskResultPayload>
									? (TaskResultPayload extends { readonly kind: "Ok"; } & { readonly value: infer TaskResultValue; }
										? TaskResultValue
										: never)
									: never)
								: never)
						>)
				>,
		): Task.Result<
			F,
			(([Task.Result<unknown, unknown>] extends [S] ? true : false) extends true ? A
				: (S extends infer InferredItem
					? (InferredItem extends Task<infer TaskResultPayload>
						? (TaskResultPayload extends { readonly kind: "Ok"; } & { readonly value: infer TaskResultValue; }
							? TaskResultValue
							: never)
						: never)
					: never))
		> =>
			Task.map(
				CoreResult.mapError<
					& E
					& (S extends infer InferredItem
						? (InferredItem extends Task<infer TaskResultPayload>
							? (TaskResultPayload extends { readonly kind: "Err"; } & { readonly error: infer TaskResultError; }
								? TaskResultError
								: never)
							: never)
						: never),
					F
				>(transform),
			)(
				task as unknown as Task.Result<
					& E
					& (S extends infer InferredItem
						? (InferredItem extends Task<infer TaskResultPayload>
							? (TaskResultPayload extends { readonly kind: "Err"; } & { readonly error: infer TaskResultError; }
								? TaskResultError
								: never)
							: never)
						: never),
					(([Task.Result<unknown, unknown>] extends [S] ? true : false) extends true ? A
						: (S extends infer InferredItem
							? (InferredItem extends Task<infer TaskResultPayload>
								? (TaskResultPayload extends { readonly kind: "Ok"; } & { readonly value: infer TaskResultValue; }
									? TaskResultValue
									: never)
								: never)
							: never))
				>,
			),

	/**
	 * Chains Task.Result computations. If the first succeeds, passes the value to transform.
	 * If the first fails, propagates the error.
	 *
	 * @see {@link Task | Task.Result.map} to transform the inner value without returning a new Task.Result.
	 *
	 * @example
	 * ```ts
	 * const loadUserId: Task.Result<string, number> = Task.Result.make.ok(42);
	 * const loadProfile = (id: number): Task.Result<string, { id: number; name: string }> =>
	 *   Task.Result.make.ok({ id, name: "Alice" });
	 *
	 * pipe(
	 *   loadUserId,
	 *   Task.Result.chain(loadProfile),
	 * ); // Task.Result resolving to Ok({ id: 42, name: "Alice" })
	 * ```
	 */
	chain: chainTaskResult,

	/**
	 * Pattern matches on a Task.Result, returning a Task of the result.
	 * Promise-returning handlers yield their resolved values.
	 *
	 * The curried form infers payload types inside `pipe`; a standalone curried mapper requires
	 * annotated handler parameters. Handlers that return unrelated types widen to the union of
	 * their returns, so a sync branch beside an async one needs no annotation.
	 *
	 * @see {@link Task | Task.Result.matchValue} to dispatch on a Task directly and return the union of
	 * handler returns.
	 *
	 * @example
	 * ```ts
	 * pipe(
	 *   Task.Result.make.ok(42),
	 *   Task.Result.match({
	 *     err: e => `Error: ${e}`,
	 *     ok: v => `Got ${v}`,
	 *   }),
	 * ); // Task resolving to "Got 42"
	 * ```
	 */
	match: matchTaskResult,

	/**
	 * Dispatches on a Task.Result value directly, returning a Task of the union of handler returns.
	 * Promise-returning handlers yield their resolved values.
	 *
	 * Dispatches on the value itself, which suits direct elimination outside pipelines
	 * (render bodies, one-off branches); use {@link Task | Task.Result.match} inside `pipe`. The returned
	 * value stays lazy.
	 *
	 * @example
	 * ```ts
	 * const label = Task.Result.matchValue(loadUser, {
	 *   ok: user => user,
	 *   err: error => error,
	 * }); // Task resolving to the union of handler returns
	 * ```
	 */
	matchValue: matchValueTaskResult,

	/**
	 * Recovers from an error by providing a fallback Task.Result.
	 * The fallback can produce a different success type or resolve with a different error type.
	 *
	 * @see {@link Task | Task.Result.recoverUnless} to conditionally recover based on the error value.
	 *
	 * @example
	 * ```ts
	 * pipe(
	 *   Task.Result.make.err("disk error"),
	 *   Task.Result.recover(() => Task.Result.make.ok("cached value")),
	 * ); // Task.Result resolving to Ok("cached value")
	 * ```
	 */
	recover:
		<
			E1,
			T extends Task.Result<unknown, unknown>,
			S extends Task.Result<unknown, unknown> = Task.Result<unknown, unknown>,
		>(
			fallback: (
				error:
					& E1
					& (S extends infer InferredItem
						? (InferredItem extends Task<infer TaskResultPayload>
							? (TaskResultPayload extends { readonly kind: "Err"; } & { readonly error: infer TaskResultError; }
								? TaskResultError
								: never)
							: never)
						: never),
			) => T,
		) =>
		<A = never>(
			task:
				& S
				& Task.Result<
					NoInfer<
						& E1
						& (S extends infer InferredItem
							? (InferredItem extends Task<infer TaskResultPayload>
								? (TaskResultPayload extends { readonly kind: "Err"; } & { readonly error: infer TaskResultError; }
									? TaskResultError
									: never)
								: never)
							: never)
					>,
					(([Task.Result<unknown, unknown>] extends [S] ? true : false) extends true ? A
						: NoInfer<
							(S extends infer InferredItem
								? (InferredItem extends Task<infer TaskResultPayload>
									? (TaskResultPayload extends { readonly kind: "Ok"; } & { readonly value: infer TaskResultValue; }
										? TaskResultValue
										: never)
									: never)
								: never)
						>)
				>,
		): Task.Result<
			(T extends infer InferredItem
				? (InferredItem extends Task<infer TaskResultPayload>
					? (TaskResultPayload extends { readonly kind: "Err"; } & { readonly error: infer TaskResultError; }
						? TaskResultError
						: never)
					: never)
				: never),
			| (([Task.Result<unknown, unknown>] extends [S] ? true : false) extends true ? A
				: (S extends infer InferredItem
					? (InferredItem extends Task<infer TaskResultPayload>
						? (TaskResultPayload extends { readonly kind: "Ok"; } & { readonly value: infer TaskResultValue; }
							? TaskResultValue
							: never)
						: never)
					: never))
			| (T extends infer InferredItem
				? (InferredItem extends Task<infer TaskResultPayload>
					? (TaskResultPayload extends { readonly kind: "Ok"; } & { readonly value: infer TaskResultValue; }
						? TaskResultValue
						: never)
					: never)
				: never)
		> =>
			Task.chain((
				result: Result<
					& E1
					& (S extends infer InferredItem
						? (InferredItem extends Task<infer TaskResultPayload>
							? (TaskResultPayload extends { readonly kind: "Err"; } & { readonly error: infer TaskResultError; }
								? TaskResultError
								: never)
							: never)
						: never),
					(([Task.Result<unknown, unknown>] extends [S] ? true : false) extends true ? A
						: (S extends infer InferredItem
							? (InferredItem extends Task<infer TaskResultPayload>
								? (TaskResultPayload extends { readonly kind: "Ok"; } & { readonly value: infer TaskResultValue; }
									? TaskResultValue
									: never)
								: never)
							: never))
				>,
			) =>
				CoreResult.is.err(result)
					? fallback(result.error) as Task.Result<
						(T extends infer InferredItem
							? (InferredItem extends Task<infer TaskResultPayload>
								? (TaskResultPayload extends { readonly kind: "Err"; } & { readonly error: infer TaskResultError; }
									? TaskResultError
									: never)
								: never)
							: never),
						| (([Task.Result<unknown, unknown>] extends [S] ? true : false) extends true ? A
							: (S extends infer InferredItem
								? (InferredItem extends Task<infer TaskResultPayload>
									? (TaskResultPayload extends { readonly kind: "Ok"; } & { readonly value: infer TaskResultValue; }
										? TaskResultValue
										: never)
									: never)
								: never))
						| (T extends infer InferredItem
							? (InferredItem extends Task<infer TaskResultPayload>
								? (TaskResultPayload extends { readonly kind: "Ok"; } & { readonly value: infer TaskResultValue; }
									? TaskResultValue
									: never)
								: never)
							: never)
					>
					: Task.make(
						result as unknown as Result<
							(T extends infer InferredItem
								? (InferredItem extends Task<infer TaskResultPayload>
									? (TaskResultPayload extends { readonly kind: "Err"; } & { readonly error: infer TaskResultError; }
										? TaskResultError
										: never)
									: never)
								: never),
							| (([Task.Result<unknown, unknown>] extends [S] ? true : false) extends true ? A
								: (S extends infer InferredItem
									? (InferredItem extends Task<infer TaskResultPayload>
										? (TaskResultPayload extends { readonly kind: "Ok"; } & { readonly value: infer TaskResultValue; }
											? TaskResultValue
											: never)
										: never)
									: never))
							| (T extends infer InferredItem
								? (InferredItem extends Task<infer TaskResultPayload>
									? (TaskResultPayload extends { readonly kind: "Ok"; } & { readonly value: infer TaskResultValue; }
										? TaskResultValue
										: never)
									: never)
								: never)
						>,
					)
			)(
				task as unknown as Task<
					Result<
						& E1
						& (S extends infer InferredItem
							? (InferredItem extends Task<infer TaskResultPayload>
								? (TaskResultPayload extends { readonly kind: "Err"; } & { readonly error: infer TaskResultError; }
									? TaskResultError
									: never)
								: never)
							: never),
						(([Task.Result<unknown, unknown>] extends [S] ? true : false) extends true ? A
							: (S extends infer InferredItem
								? (InferredItem extends Task<infer TaskResultPayload>
									? (TaskResultPayload extends { readonly kind: "Ok"; } & { readonly value: infer TaskResultValue; }
										? TaskResultValue
										: never)
									: never)
								: never))
					>
				>,
			) as unknown as Task.Result<
				(T extends infer InferredItem
					? (InferredItem extends Task<infer TaskResultPayload>
						? (TaskResultPayload extends { readonly kind: "Err"; } & { readonly error: infer TaskResultError; }
							? TaskResultError
							: never)
						: never)
					: never),
				| (([Task.Result<unknown, unknown>] extends [S] ? true : false) extends true ? A
					: (S extends infer InferredItem
						? (InferredItem extends Task<infer TaskResultPayload>
							? (TaskResultPayload extends { readonly kind: "Ok"; } & { readonly value: infer TaskResultValue; }
								? TaskResultValue
								: never)
							: never)
						: never))
				| (T extends infer InferredItem
					? (InferredItem extends Task<infer TaskResultPayload>
						? (TaskResultPayload extends { readonly kind: "Ok"; } & { readonly value: infer TaskResultValue; }
							? TaskResultValue
							: never)
						: never)
					: never)
			>,

	/**
	 * Recovers from an error unless the predicate `isBlocked` returns true for that error.
	 *
	 * @see {@link Predicate} to build reusable error tests from combinators.
	 * The fallback can produce a different success type, widening the result to `Task.Result<E1 | E2, A | B>`.
	 *
	 * @see {@link Task | Task.Result.recover} for unconditional error recovery.
	 *
	 * @example
	 * ```ts
	 * pipe(
	 *   fetchTask,
	 *   Task.Result.recoverUnless(
	 *     (e) => e === "fatal",
	 *     () => Task.Result.make.ok("fallback")
	 *   )
	 * );
	 * ```
	 */
	recoverUnless:
		<E1, E2 = never, B = never, S extends Task.Result<unknown, unknown> = Task.Result<unknown, unknown>>(
			isBlocked: Predicate<
				& E1
				& (S extends infer InferredItem
					? (InferredItem extends Task<infer TaskResultPayload>
						? (TaskResultPayload extends { readonly kind: "Err"; } & { readonly error: infer TaskResultError; }
							? TaskResultError
							: never)
						: never)
					: never)
			>,
			fallback: (
				error:
					& E1
					& (S extends infer InferredItem
						? (InferredItem extends Task<infer TaskResultPayload>
							? (TaskResultPayload extends { readonly kind: "Err"; } & { readonly error: infer TaskResultError; }
								? TaskResultError
								: never)
							: never)
						: never),
			) => Task.Result<E2, B>,
		) =>
		<Ex extends E1 = E1, A = never>(
			task:
				& S
				& Task.Result<
					(([Task.Result<unknown, unknown>] extends [S] ? true : false) extends true ? Ex
						: NoInfer<
							& E1
							& (S extends infer InferredItem
								? (InferredItem extends Task<infer TaskResultPayload>
									? (TaskResultPayload extends { readonly kind: "Err"; } & { readonly error: infer TaskResultError; }
										? TaskResultError
										: never)
									: never)
								: never)
						>),
					(([Task.Result<unknown, unknown>] extends [S] ? true : false) extends true ? A
						: NoInfer<
							(S extends infer InferredItem
								? (InferredItem extends Task<infer TaskResultPayload>
									? (TaskResultPayload extends { readonly kind: "Ok"; } & { readonly value: infer TaskResultValue; }
										? TaskResultValue
										: never)
									: never)
								: never)
						>)
				>,
		): Task.Result<
			(([Task.Result<unknown, unknown>] extends [S] ? true : false) extends true ? Ex
				: (S extends infer InferredItem
					? (InferredItem extends Task<infer TaskResultPayload>
						? (TaskResultPayload extends { readonly kind: "Err"; } & { readonly error: infer TaskResultError; }
							? TaskResultError
							: never)
						: never)
					: never)) | E2,
			(([Task.Result<unknown, unknown>] extends [S] ? true : false) extends true ? A
				: (S extends infer InferredItem
					? (InferredItem extends Task<infer TaskResultPayload>
						? (TaskResultPayload extends { readonly kind: "Ok"; } & { readonly value: infer TaskResultValue; }
							? TaskResultValue
							: never)
						: never)
					: never)) | B
		> =>
			Task.chain((
				result: Result<
					(([Task.Result<unknown, unknown>] extends [S] ? true : false) extends true ? Ex
						: (S extends infer InferredItem
							? (InferredItem extends Task<infer TaskResultPayload>
								? (TaskResultPayload extends { readonly kind: "Err"; } & { readonly error: infer TaskResultError; }
									? TaskResultError
									: never)
								: never)
							: never)),
					(([Task.Result<unknown, unknown>] extends [S] ? true : false) extends true ? A
						: (S extends infer InferredItem
							? (InferredItem extends Task<infer TaskResultPayload>
								? (TaskResultPayload extends { readonly kind: "Ok"; } & { readonly value: infer TaskResultValue; }
									? TaskResultValue
									: never)
								: never)
							: never))
				>,
			) =>
				CoreResult.is.err(result)
					&& !isBlocked(
						result.error as unknown as
							& E1
							& (S extends infer InferredItem
								? (InferredItem extends Task<infer TaskResultPayload>
									? (TaskResultPayload extends { readonly kind: "Err"; } & { readonly error: infer TaskResultError; }
										? TaskResultError
										: never)
									: never)
								: never),
					)
					? fallback(
						result.error as unknown as
							& E1
							& (S extends infer InferredItem
								? (InferredItem extends Task<infer TaskResultPayload>
									? (TaskResultPayload extends { readonly kind: "Err"; } & { readonly error: infer TaskResultError; }
										? TaskResultError
										: never)
									: never)
								: never),
					)
					: Task.make(
						result as unknown as Result<
							(([Task.Result<unknown, unknown>] extends [S] ? true : false) extends true ? Ex
								: (S extends infer InferredItem
									? (InferredItem extends Task<infer TaskResultPayload>
										? (TaskResultPayload extends { readonly kind: "Err"; } & { readonly error: infer TaskResultError; }
											? TaskResultError
											: never)
										: never)
									: never)) | E2,
							(([Task.Result<unknown, unknown>] extends [S] ? true
								: false) extends true ? A
								: (S extends infer InferredItem
									? (InferredItem extends Task<infer TaskResultPayload>
										? (TaskResultPayload extends { readonly kind: "Ok"; } & { readonly value: infer TaskResultValue; }
											? TaskResultValue
											: never)
										: never)
									: never)) | B
						>,
					)
			)(
				task as unknown as Task<
					Result<
						(([Task.Result<unknown, unknown>] extends [S] ? true : false) extends true ? Ex
							: (S extends infer InferredItem
								? (InferredItem extends Task<infer TaskResultPayload>
									? (TaskResultPayload extends { readonly kind: "Err"; } & { readonly error: infer TaskResultError; }
										? TaskResultError
										: never)
									: never)
								: never)),
						(([Task.Result<unknown, unknown>] extends [S] ? true : false) extends true ? A
							: (S extends infer InferredItem
								? (InferredItem extends Task<infer TaskResultPayload>
									? (TaskResultPayload extends { readonly kind: "Ok"; } & { readonly value: infer TaskResultValue; }
										? TaskResultValue
										: never)
									: never)
								: never))
					>
				>,
			) as unknown as Task.Result<
				(([Task.Result<unknown, unknown>] extends [S] ? true : false) extends true ? Ex
					: (S extends infer InferredItem
						? (InferredItem extends Task<infer TaskResultPayload>
							? (TaskResultPayload extends { readonly kind: "Err"; } & { readonly error: infer TaskResultError; }
								? TaskResultError
								: never)
							: never)
						: never)) | E2,
				(([Task.Result<unknown, unknown>] extends [S] ? true : false) extends true ? A
					: (S extends infer InferredItem
						? (InferredItem extends Task<infer TaskResultPayload>
							? (TaskResultPayload extends { readonly kind: "Ok"; } & { readonly value: infer TaskResultValue; }
								? TaskResultValue
								: never)
							: never)
						: never)) | B
			>,

	/**
	 * Returns the success value or a default value if the Task.Result is an error.
	 * The default can be a different type, widening the result to `Task<Awaited<A | B>>`.
	 *
	 * @example
	 * ```ts
	 * pipe(
	 *   Task.Result.make.err("oops"),
	 *   Task.Result.getOrElse(() => 0),
	 * ); // Task resolving to 0
	 * ```
	 */
	getOrElse:
		<B>(fallback: () => B) =>
		<S extends Task.Result<unknown, unknown> = Task.Result<unknown, unknown>>(
			task: S,
		): Task<
			Awaited<
				(S extends infer InferredItem
					? (InferredItem extends Task<infer TaskResultPayload>
						? (TaskResultPayload extends { readonly kind: "Ok"; } & { readonly value: infer TaskResultValue; }
							? TaskResultValue
							: never)
						: never)
					: never) | B
			>
		> =>
		(signal) =>
			Deferred.from.Promise(
				Deferred.to.Promise(
					(task as unknown as Task.Result<
						unknown,
						(S extends infer InferredItem
							? (InferredItem extends Task<infer TaskResultPayload>
								? (TaskResultPayload extends { readonly kind: "Ok"; } & { readonly value: infer TaskResultValue; }
									? TaskResultValue
									: never)
								: never)
							: never)
					>)(signal),
				).then(CoreResult.getOrElse<B>(fallback)),
			),

	/**
	 * Executes a side effect on the success value without changing the Task.Result.
	 * Useful for logging or debugging.
	 *
	 * @see {@link Task | Task.Result.tapError} to perform a side effect on the error value.
	 *
	 * @example
	 * ```ts
	 * pipe(
	 *   Task.Result.make.ok({ status: "done" }),
	 *   Task.Result.tap(v => console.log("Success:", v)),
	 * );
	 * ```
	 */
	tap:
		<A, S extends Task.Result<unknown, unknown> = Task.Result<unknown, unknown>>(
			sideEffect: (
				value:
					& A
					& (S extends infer InferredItem
						? (InferredItem extends Task<infer TaskResultPayload>
							? (TaskResultPayload extends { readonly kind: "Ok"; } & { readonly value: infer TaskResultValue; }
								? TaskResultValue
								: never)
							: never)
						: never),
			) => void,
		) =>
		<E = never>(
			task:
				& S
				& Task.Result<
					E,
					NoInfer<
						& A
						& (S extends infer InferredItem
							? (InferredItem extends Task<infer TaskResultPayload>
								? (TaskResultPayload extends { readonly kind: "Ok"; } & { readonly value: infer TaskResultValue; }
									? TaskResultValue
									: never)
								: never)
							: never)
					>
				>,
		): Task.Result<
			E,
			& A
			& (S extends infer InferredItem
				? (InferredItem extends Task<infer TaskResultPayload>
					? (TaskResultPayload extends { readonly kind: "Ok"; } & { readonly value: infer TaskResultValue; }
						? TaskResultValue
						: never)
					: never)
				: never)
		> =>
			Task.map(
				CoreResult.tap<
					& A
					& (S extends infer InferredItem
						? (InferredItem extends Task<infer TaskResultPayload>
							? (TaskResultPayload extends { readonly kind: "Ok"; } & { readonly value: infer TaskResultValue; }
								? TaskResultValue
								: never)
							: never)
						: never)
				>(sideEffect),
			)(task),

	/**
	 * Executes a side effect on the error value without changing the Task.Result.
	 * Useful for logging or reporting async errors.
	 *
	 * @see {@link Task | Task.Result.tap} to perform a side effect on the success value.
	 *
	 * @example
	 * ```ts
	 * pipe(
	 *   fetchUser(id),
	 *   Task.Result.tapError(e => console.error("fetch failed:", e)),
	 *   Task.Result.chain(saveToCache),
	 * )
	 * ```
	 */
	tapError:
		<E, S extends Task.Result<unknown, unknown> = Task.Result<unknown, unknown>>(
			sideEffect: (
				error:
					& E
					& (S extends infer InferredItem
						? (InferredItem extends Task<infer TaskResultPayload>
							? (TaskResultPayload extends { readonly kind: "Err"; } & { readonly error: infer TaskResultError; }
								? TaskResultError
								: never)
							: never)
						: never),
			) => void,
		) =>
		<Ex extends E = E, A = never>(
			task:
				& S
				& Task.Result<
					(([Task.Result<unknown, unknown>] extends [S] ? true : false) extends true ? Ex
						: NoInfer<
							& E
							& (S extends infer InferredItem
								? (InferredItem extends Task<infer TaskResultPayload>
									? (TaskResultPayload extends { readonly kind: "Err"; } & { readonly error: infer TaskResultError; }
										? TaskResultError
										: never)
									: never)
								: never)
						>),
					(([Task.Result<unknown, unknown>] extends [S] ? true : false) extends true ? A
						: NoInfer<
							(S extends infer InferredItem
								? (InferredItem extends Task<infer TaskResultPayload>
									? (TaskResultPayload extends { readonly kind: "Ok"; } & { readonly value: infer TaskResultValue; }
										? TaskResultValue
										: never)
									: never)
								: never)
						>)
				>,
		): Task.Result<
			(([Task.Result<unknown, unknown>] extends [S] ? true : false) extends true ? Ex
				: (S extends infer InferredItem
					? (InferredItem extends Task<infer TaskResultPayload>
						? (TaskResultPayload extends { readonly kind: "Err"; } & { readonly error: infer TaskResultError; }
							? TaskResultError
							: never)
						: never)
					: never)),
			(([Task.Result<unknown, unknown>] extends [S] ? true : false) extends true ? A
				: (S extends infer InferredItem
					? (InferredItem extends Task<infer TaskResultPayload>
						? (TaskResultPayload extends { readonly kind: "Ok"; } & { readonly value: infer TaskResultValue; }
							? TaskResultValue
							: never)
						: never)
					: never))
		> =>
			Task.map(
				CoreResult.tapError<
					(([Task.Result<unknown, unknown>] extends [S] ? true : false) extends true ? Ex
						: (S extends infer InferredItem
							? (InferredItem extends Task<infer TaskResultPayload>
								? (TaskResultPayload extends { readonly kind: "Err"; } & { readonly error: infer TaskResultError; }
									? TaskResultError
									: never)
								: never)
							: never))
				>(
					sideEffect as (
						error: ([Task.Result<unknown, unknown>] extends [S] ? true : false) extends true ? Ex
							: (S extends infer InferredItem
								? (InferredItem extends Task<infer TaskResultPayload>
									? (TaskResultPayload extends { readonly kind: "Err"; } & { readonly error: infer TaskResultError; }
										? TaskResultError
										: never)
									: never)
								: never),
					) => void,
				),
			)(
				task as unknown as Task.Result<
					(([Task.Result<unknown, unknown>] extends [S] ? true : false) extends true ? Ex
						: (S extends infer InferredItem
							? (InferredItem extends Task<infer TaskResultPayload>
								? (TaskResultPayload extends { readonly kind: "Err"; } & { readonly error: infer TaskResultError; }
									? TaskResultError
									: never)
								: never)
							: never)),
					(([Task.Result<unknown, unknown>] extends [S] ? true : false) extends true ? A
						: (S extends infer InferredItem
							? (InferredItem extends Task<infer TaskResultPayload>
								? (TaskResultPayload extends { readonly kind: "Ok"; } & { readonly value: infer TaskResultValue; }
									? TaskResultValue
									: never)
								: never)
							: never))
				>,
			),

	/**
	 * Applies a function wrapped in a Task.Result to a value wrapped in a Task.Result.
	 * Both Tasks run in parallel.
	 *
	 * @example
	 * ```ts
	 * const add = (a: number) => (b: number) => a + b;
	 * pipe(
	 *   Task.Result.make.ok(add),
	 *   Task.Result.apply(Task.Result.make.ok(5)),
	 *   Task.Result.apply(Task.Result.make.ok(3)),
	 * ); // Task.Result resolving to Ok(8)
	 * ```
	 */
	apply:
		<E2 = never, A = never>(taskResultValue: Task.Result<E2, A>) =>
		<B = never, E1 = never, S extends Task.Result<unknown, unknown> = Task.Result<unknown, unknown>>(
			taskResultFunction:
				& S
				& Task.Result<
					NoInfer<
						(([Task.Result<unknown, unknown>] extends [S] ? true : false) extends true ? E1
							: (S extends infer InferredItem
								? (InferredItem extends Task<infer TaskResultPayload>
									? (TaskResultPayload extends { readonly kind: "Err"; } & { readonly error: infer TaskResultError; }
										? TaskResultError
										: never)
									: never)
								: never))
					>,
					(
						value: A,
					) => ([Task.Result<unknown, unknown>] extends [S] ? true : false) extends true ? B
						: ((S extends infer InferredItem
							? (InferredItem extends Task<infer TaskResultPayload>
								? (TaskResultPayload extends { readonly kind: "Ok"; } & { readonly value: infer TaskResultValue; }
									? TaskResultValue
									: never)
								: never)
							: never) extends (value: never) => infer TaskResultFunctionReturn ? TaskResultFunctionReturn : never)
				>,
		): Task.Result<
			(([Task.Result<unknown, unknown>] extends [S] ? true : false) extends true ? E1
				: (S extends infer InferredItem
					? (InferredItem extends Task<infer TaskResultPayload>
						? (TaskResultPayload extends { readonly kind: "Err"; } & { readonly error: infer TaskResultError; }
							? TaskResultError
							: never)
						: never)
					: never)) | E2,
			([Task.Result<unknown, unknown>] extends [S] ? true : false) extends true ? B
				: ((S extends infer InferredItem
					? (InferredItem extends Task<infer TaskResultPayload>
						? (TaskResultPayload extends { readonly kind: "Ok"; } & { readonly value: infer TaskResultValue; }
							? TaskResultValue
							: never)
						: never)
					: never) extends (value: never) => infer TaskResultFunctionReturn ? TaskResultFunctionReturn
					: never)
		> =>
		(signal) =>
			Deferred.from.Promise(
				Promise.all([
					Deferred.to.Promise(
						(taskResultFunction as unknown as Task.Result<
							(([Task.Result<unknown, unknown>] extends [S] ? true : false) extends true ? E1
								: (S extends infer InferredItem
									? (InferredItem extends Task<infer TaskResultPayload>
										? (TaskResultPayload extends { readonly kind: "Err"; } & { readonly error: infer TaskResultError; }
											? TaskResultError
											: never)
										: never)
									: never)),
							(value: A) => ([Task.Result<unknown, unknown>] extends [S] ? true : false) extends true ? B
								: ((S extends infer InferredItem
									? (InferredItem extends Task<infer TaskResultPayload>
										? (TaskResultPayload extends { readonly kind: "Ok"; } & { readonly value: infer TaskResultValue; }
											? TaskResultValue
											: never)
										: never)
									: never) extends (value: never) => infer TaskResultFunctionReturn ? TaskResultFunctionReturn
									: never)
						>)(signal),
					),
					Deferred.to.Promise(taskResultValue(signal)),
				]).then(([of_, oa]) => CoreResult.apply(oa)(of_)),
			),

	/**
	 * Executes a `Task.Result` with an optional signal, returning `Deferred<Result<E, A>>`.
	 * Use as a terminal step in a `pipe` chain.
	 *
	 * @example
	 * ```ts
	 * const controller = new AbortController();
	 * const result = await pipe(
	 *     fetchUser("42"),
	 *     Task.Result.chain(user => fetchPosts(user.id)),
	 *     Task.Result.run(controller.signal),
	 * );
	 * if (Result.is.ok(result)) render(result.value);
	 * ```
	 */
	run: (signal?: AbortSignal) => <E = never, A = never>(task: Task.Result<E, A>): Deferred<Result<E, A>> => task(signal),

	/**
	 * Converts a Task.Result value into an object containing a single property.
	 * Initiates the pipeline accumulator record.
	 *
	 * One call writes exactly one key, so a name chosen at runtime yields a union of the possible
	 * shapes instead of promising every alternative field at once.
	 *
	 * @example
	 * ```ts
	 * pipe(Task.Result.make.ok(42), Task.Result.assignTo("value")); // Task.Result({ value: 42 })
	 * ```
	 */
	assignTo:
		<K extends string>(key: K) =>
		<E = never, A = unknown>(
			task: Task.Result<E, A>,
		): Task.Result<
			E,
			(K extends unknown ? ({} extends Record<K, unknown> ? Partial<Record<K, A>> : Record<K, A>) : never)
		> =>
			mapTaskResult<
				A,
				(K extends unknown ? ({} extends Record<K, unknown> ? Partial<Record<K, A>> : Record<K, A>) : never)
			>((
				value,
			) => ({
				[key]: value,
			} as (K extends unknown ? ({} extends Record<K, unknown> ? Partial<Record<K, A>> : Record<K, A>) : never)))(task),

	/**
	 * Evaluates a new Task.Result using the current accumulator and attaches the output to a new key.
	 * The key must not already exist on the accumulator — use `map` to update an existing field.
	 * The accumulator is expected to be a plain object (own enumerable properties).
	 *
	 * The key is checked at compile time against the accumulator as a whole: a key chosen at
	 * runtime, a widened `string`, or the string form of a numeric field is rejected when it can
	 * match an existing field, rather than silently dropping a branch.
	 *
	 * @example
	 * ```ts
	 * pipe(
	 *   Task.Result.make.ok({ a: 1 }),
	 *   Task.Result.assign("b", ({ a }) => Task.Result.make.ok(a + 1))
	 * ); // Task.Result({ a: 1, b: 2 })
	 * ```
	 */
	assign:
		<K extends string, E2, A extends object, B>(
			key: K & ([K & `${(A extends unknown ? keyof A : never) & (string | number)}`] extends [never] ? unknown : never),
			transform: (value: A) => Task.Result<E2, B>,
		) =>
		<E1 = never>(
			task: Task.Result<E1, A>,
		): Task.Result<
			E1 | E2,
			A & (K extends unknown ? ({} extends Record<K, unknown> ? Partial<Record<K, B>> : Record<K, B>) : never)
		> =>
			chainTaskResult<
				A,
				Task.Result<
					E2,
					A & (K extends unknown ? ({} extends Record<K, unknown> ? Partial<Record<K, B>> : Record<K, B>) : never)
				>
			>((acc) =>
				mapTaskResult<
					B,
					A & (K extends unknown ? ({} extends Record<K, unknown> ? Partial<Record<K, B>> : Record<K, B>) : never)
				>((val) => {
					const accumulator = { ...(acc as unknown as Record<string, unknown>), [key]: val } as
						& A
						& (K extends unknown ? ({} extends Record<K, unknown> ? Partial<Record<K, B>> : Record<K, B>) : never);
					return accumulator;
				})(transform(acc))
			)(task) as Task.Result<
				E1 | E2,
				A & (K extends unknown ? ({} extends Record<K, unknown> ? Partial<Record<K, B>> : Record<K, B>) : never)
			>,

	/**
	 * Combines a record of Task.Results into a single Task.Result of a record. Own string and symbol keys are processed in key order; inherited fields are not supported.
	 * Evaluates all tasks in parallel on a signal linked to the caller's, forwarding it down to each field task.
	 * Settles with the first Err in completion order and aborts the remaining fields; an already-aborted caller signal settles `Err(Aborted)` before any field task starts. A field whose value is `undefined` is skipped and typed optional in the output record.
	 * An input typed with an index signature — `Record<string, Task.Result<...>>` — types every output
	 * field optional, because the dictionary does not promise which keys are present.
	 *
	 * @example
	 * ```ts
	 * Task.Result.struct({
	 *   name: Task.Result.make.ok("Alice"),
	 *   age: Task.Result.make.ok(30)
	 * }); // Task.Result({ name: "Alice", age: 30 })
	 * ```
	 */
	struct: <T extends object = {}>(
		fields: T & { readonly [K in (T extends unknown ? keyof T : never)]?: Task.Result<unknown, unknown> | undefined; },
	): Task.Result<
		((T extends object ? T[keyof T] : never) extends infer InferredItem
			? (InferredItem extends Task<infer TaskResultPayload>
				? (TaskResultPayload extends { readonly kind: "Err"; } & { readonly error: infer TaskResultError; }
					? TaskResultError
					: never)
				: never)
			: never) | Aborted,
		(T extends unknown ? {
				[
					StructKey in keyof (
						& {
							[K in keyof T as {} extends Record<K, unknown> ? never : undefined extends T[K] ? never : K]:
								(T[K] extends infer InferredItem
									? (InferredItem extends Task<infer TaskResultPayload>
										? (TaskResultPayload extends { readonly kind: "Ok"; } & { readonly value: infer TaskResultValue; }
											? TaskResultValue
											: never)
										: never)
									: never);
						}
						& {
							[
								K in keyof T as {} extends Record<K, unknown> ? K : undefined extends T[K] ? K
								: never
							]?:
								(NonNullable<T[K]> extends infer InferredItem
									? (InferredItem extends Task<infer TaskResultPayload>
										? (TaskResultPayload extends { readonly kind: "Ok"; } & { readonly value: infer TaskResultValue; }
											? TaskResultValue
											: never)
										: never)
									: never);
						}
					)
				]: (
					& {
						[
							K in keyof T as {} extends Record<K, unknown> ? never : undefined extends T[K] ? never : K
						]:
							(T[K] extends infer InferredItem
								? (InferredItem extends Task<infer TaskResultPayload>
									? (TaskResultPayload extends { readonly kind: "Ok"; } & { readonly value: infer TaskResultValue; }
										? TaskResultValue
										: never)
									: never)
								: never);
					}
					& {
						[K in keyof T as {} extends Record<K, unknown> ? K : undefined extends T[K] ? K : never]?:
							(NonNullable<T[K]> extends infer InferredItem
								? (InferredItem extends Task<infer TaskResultPayload>
									? (TaskResultPayload extends { readonly kind: "Ok"; } & { readonly value: infer TaskResultValue; }
										? TaskResultValue
										: never)
									: never)
								: never);
					}
				)[StructKey];
			}
			: never)
	> => {
		type StructReturn = ReturnType<typeof TaskResult.struct<T>>;
		type StructResult = StructReturn extends Task<infer Resolved> ? Resolved : never;
		type Out = StructResult extends infer U
			? U extends { readonly kind: "Ok"; readonly value: infer ValuePayload; } ? ValuePayload : never
			: never;
		return (callerSignal) =>
			Deferred.from.Promise(
				new Promise<
					Result<
						((T extends object ? T[keyof T] : never) extends infer InferredItem
							? (InferredItem extends Task<infer TaskResultPayload>
								? (TaskResultPayload extends { readonly kind: "Err"; } & { readonly error: infer TaskResultError; }
									? TaskResultError
									: never)
								: never)
							: never) | Aborted,
						Out
					>
				>((resolve) => {
					type StructE =
						| ((T extends object ? T[keyof T] : never) extends infer InferredItem
							? (InferredItem extends Task<infer TaskResultPayload>
								? (TaskResultPayload extends { readonly kind: "Err"; } & { readonly error: infer TaskResultError; }
									? TaskResultError
									: never)
								: never)
							: never)
						| Aborted;
					type R = Out;

					if (callerSignal?.aborted) {
						resolve(CoreResult.make.err(Aborted.make(callerSignal.reason)));
						return;
					}

					const keys = Reflect.ownKeys(fields).filter((key) => (fields as Record<PropertyKey, unknown>)[key] !== undefined);
					const len = keys.length;
					if (len === 0) {
						resolve(CoreResult.make.ok({} as R));
						return;
					}

					const internalController = new AbortController();
					const activeSignal = internalController.signal;

					let isSettled = false;

					// oxlint-disable-next-line prefer-const
					let onCallerAbort: () => void;

					const settle = (result: Result<StructE, R>): void => {
						isSettled = true;
						if (callerSignal) {
							callerSignal.removeEventListener("abort", onCallerAbort);
						}
						if (CoreResult.is.err(result)) {
							internalController.abort();
						}
						resolve(result);
					};

					onCallerAbort = () => {
						settle(CoreResult.make.err(Aborted.make(callerSignal!.reason)));
					};

					if (callerSignal) {
						callerSignal.addEventListener("abort", onCallerAbort, { once: true });
					}

					const values = new Array<unknown>(len);
					let completedCount = 0;

					const onFieldSettled = (index: number) => (fieldResult: Result<unknown, unknown>): void => {
						if (isSettled) {
							return;
						}
						if (CoreResult.is.err(fieldResult)) {
							settle(fieldResult as unknown as Result<StructE, R>);
							return;
						}
						values[index] = fieldResult.value;
						completedCount++;
						if (completedCount === len) {
							const record = {} as R;
							for (let j = 0; j < len; j++) {
								record[keys[j] as keyof R] = values[j] as R[keyof R];
							}
							settle(CoreResult.make.ok(record));
						}
					};

					for (let i = 0; i < len; i++) {
						const key = keys[i];
						const fieldTask = fields[key as keyof T] as Task.Result<unknown, unknown>;
						void Deferred.to.Promise(fieldTask(activeSignal)).then(onFieldSettled(i));
					}
				}),
			);
	},

	/**
	 * Retries a fallible Task.Result according to a RetryPolicy.
	 * If the task succeeds, returns Ok immediately.
	 * If the task fails, retries until `policy.attempts` total attempts are spent, with delays
	 * generated by the policy. An optional `budget` on the policy bounds the whole sequence in
	 * wall-clock time: once the time spent plus the next delay would exceed it, the run settles
	 * with the last error. A non-finite delay — `Infinity` supplied by the policy or produced by
	 * overflow — never schedules another attempt either; the run settles with that same last error.
	 * Any optional `when` predicate or `onRetry` callback configured on the `RetryPolicy`
	 * will filter retriable errors and emit telemetry events before each backoff delay.
	 *
	 * The policy is built before the pipeline, so annotate it — `RetryPolicy<CheckoutError>` —
	 * and its `when` and `onRetry` callbacks see the task's exact error union. An inline,
	 * unannotated policy widens those callbacks to `unknown`, and a policy typed narrower than
	 * the task's union is rejected at the call.
	 *
	 * @see {@link RetryPolicy} for the attempts contract.
	 *
	 * @example
	 * ```ts
	 * const policy: RetryPolicy<FetchError> = RetryPolicy.exponential({
	 *   attempts: 3,
	 *   initial: Duration.milliseconds(100),
	 *   when: (err) => isTransient(err),
	 *   onRetry: ({ attempt, error, delay }) => console.warn(`Retry ${attempt}: ${error}`),
	 * });
	 * const retryableFetch = pipe(
	 *   fetchData,
	 *   Task.Result.retry(policy),
	 * );
	 * ```
	 */
	retry:
		<E = unknown>(policy: RetryPolicy<E>) =>
		<E1 extends E = E, A = unknown>(task: Task.Result<E1, A>): Task.Result<E1, A> =>
		(signal) =>
			Deferred.from.Promise((() => {
				const { attempts: rawAttempts, when: shouldRetry, onRetry: onRetryCallback } = policy;
				const attempts = toPositiveInteger(rawAttempts) ?? 1;
				const startedAt = Date.now();
				const budgetMs = normalizeBudgetMs(policy);

				const wait = (duration: Duration): Promise<void> => waitForDelay(Duration.to.milliseconds(duration), signal);

				const executeAttempt = (attempt: number): Promise<Result<E1, A>> =>
					Deferred.to.Promise(task(signal)).then((res) => {
						if (CoreResult.is.ok(res) || attempt >= attempts || signal?.aborted) {
							return res;
						}
						if (shouldRetry && !shouldRetry(res.error)) { return res; }
						const delay = policy.getDelay(attempt);
						if (shouldStopRetrying(startedAt, Duration.to.milliseconds(delay), budgetMs)) { return res; }
						onRetryCallback?.({ attempt, error: res.error, delay });
						return wait(delay).then(() => signal?.aborted ? res : executeAttempt(attempt + 1));
					});

				return executeAttempt(1);
			})()),

	/**
	 * Runs a cursor-driven loader from `None` until a page returns `next: None`, collecting every item.
	 *
	 * Pages are requested sequentially, because each cursor comes from the page before it. The
	 * first `Err` ends the run and returns that error; pages already collected are not returned.
	 * The loader receives the caller's signal, and the run settles with `Aborted` when the signal
	 * aborts before the next page starts.
	 *
	 * @see {@link Task | Task.Result.all} to run independent tasks instead of a cursor chain.
	 * @see {@link Task | Task.Result.poll} to repeat one task until its value is ready.
	 *
	 * @example
	 * ```ts
	 * const loadAllIssues = Task.Result.paginate(fetchIssuePage);
	 *
	 * const issues = await loadAllIssues();
	 * if (Result.is.ok(issues)) {
	 *   console.log(issues.value.length);
	 * }
	 * ```
	 */
	paginate:
		<E, A, C>(
			load: (cursor: Maybe<C>) => Task.Result<E, { readonly items: readonly A[]; readonly next: Maybe<C>; }>,
		): Task.Result<E | Aborted, readonly A[]> =>
		(signal) =>
			Deferred.from.Promise((() => {
				const items: A[] = [];

				const run = (cursor: Maybe<C>): Promise<Result<E | Aborted, readonly A[]>> => {
					if (signal?.aborted) {
						return globalThis.Promise.resolve(CoreResult.make.err(Aborted.make(signal.reason)));
					}
					return Deferred.to.Promise(load(cursor)(signal)).then((page) => {
						if (!CoreResult.is.ok(page)) {
							return CoreResult.make.err(page.error);
						}
						const pageItems = page.value.items;
						for (let i = 0; i < pageItems.length; i++) {
							items.push(pageItems[i]);
						}
						if (page.value.next.kind === "None") {
							return CoreResult.make.ok(items);
						}
						return run(page.value.next);
					});
				};

				return run(CoreMaybe.make.none());
			})()),

	/**
	 * Repeats a fallible task until its value satisfies `until`, keeping the value that satisfied it.
	 *
	 * @see {@link Predicate} to build reusable predicates from combinators.
	 *
	 * `until`, `every`, and `attempts` behave exactly as they do in `Task.poll`: `attempts` is a
	 * positive integer, and the last value is returned when it runs out. The difference is the error
	 * channel: the first `Err` ends the loop, because retrying a failed attempt belongs to
	 * `Task.Result.retry`.
	 *
	 * @see {@link Task.poll} for the infallible form.
	 * @see {@link Task | Task.Result.retry} to repeat a failed attempt rather than a successful one.
	 *
	 * @example
	 * ```ts
	 * const waitForExport = pipe(
	 *   fetchExportJob,
	 *   Task.Result.poll({ until: (job) => job.status !== "pending", every: Duration.seconds(2) }),
	 * );
	 * ```
	 */
	poll:
		<A>(options: { readonly until: Predicate<A>; readonly every?: Duration; readonly attempts?: number; }) =>
		<E = never>(task: Task.Result<E, A>): Task.Result<E, A> =>
		(signal) =>
			Deferred.from.Promise((() => {
				const { until: predicate, every: everyDuration } = options;
				const attempts = options.attempts === undefined ? undefined : (toPositiveInteger(options.attempts) ?? 1);

				const wait = (): Promise<void> => waitForDelay(everyDuration ? Duration.to.milliseconds(everyDuration) : 0, signal);

				const executeAttempt = (attempt: number): Promise<Result<E, A>> =>
					Deferred.to.Promise(task(signal)).then((res) => {
						if (!CoreResult.is.ok(res)) {
							return res;
						}
						if (predicate(res.value)) {
							return res;
						}
						if (attempts !== undefined && attempt >= attempts) {
							return res;
						}
						if (signal?.aborted) {
							return res;
						}
						return wait().then(() => signal?.aborted ? res : executeAttempt(attempt + 1));
					});

				return executeAttempt(1);
			})()),

	/**
	 * Times out a fallible task, resolving to `Err(policy.onTimeout())` if the policy's duration
	 * elapses before the task completes. Bounding a whole retry sequence is the job of the
	 * policy's `budget` on `RetryPolicy`, not of per-attempt timeouts.
	 *
	 * @example
	 * ```ts
	 * const fetchWithTimeout = pipe(
	 *   fetchTask,
	 *   Task.Result.timeout(TimeoutPolicy.after({ duration: Duration.seconds(5), onTimeout: () => "Request timed out" }))
	 * );
	 * ```
	 */
	timeout:
		<const E2>(policy: TimeoutPolicy<E2>) =>
		<E1 = never, A = unknown>(task: Task.Result<E1, A>): Task.Result<E1 | E2, A> =>
		(outerSignal) =>
			Deferred.from.Promise((() => {
				const timeoutMs = toOptionalTimerMs(Duration.to.milliseconds(policy.duration));
				const controller = new AbortController();
				let cancelTimer: (() => void) | undefined;

				const onOuterAbort = () => {
					controller.abort();
				};

				const cleanUp = () => {
					cancelTimer?.();
					cancelTimer = undefined;
					outerSignal?.removeEventListener("abort", onOuterAbort);
				};

				if (outerSignal) {
					if (outerSignal.aborted) {
						controller.abort();
					} else {
						outerSignal.addEventListener("abort", onOuterAbort, { once: true });
					}
				}

				const taskPromise = Deferred.to.Promise(task(controller.signal)).then((res): Result<E1 | E2, A> => {
					cleanUp();
					return res;
				});
				const deadlinePromise = timeoutMs === undefined ? undefined : new Promise<Result<E1 | E2, A>>((resolve) => {
					cancelTimer = scheduleTimer(timeoutMs, () => {
						cleanUp();
						resolve(CoreResult.make.err(policy.onTimeout()));
						controller.abort();
					});
				});
				return deadlinePromise === undefined ? taskPromise : Promise.race([taskPromise, deadlinePromise]);
			})()),

	/**
	 * Runs multiple fallible tasks in parallel and collects their successful values into a tuple.
	 *
	 * - An optional `concurrency` option limits the number of tasks executing at any given time;
	 *   a provided nonpositive or non-integer value clamps to 1, and omitting the option runs all
	 *   tasks unbounded.
	 * - Short-circuits on the first `Err`: cancels all currently active tasks and avoids starting queued tasks.
	 * - If caller's `signal` is already aborted, returns `Aborted` immediately without starting work.
	 * - If caller's `signal` aborts during execution, cancels active work and settles immediately with `Aborted`.
	 *
	 * @see {@link Task | Task.Result.allSettled} to collect all outcomes without short-circuiting on failure.
	 *
	 * @example
	 * ```ts
	 * const result = await Task.Result.all([loadUser, loadPreferences])();
	 * if (Result.is.ok(result)) {
	 *   const [user, preferences] = result.value;
	 * }
	 * ```
	 */
	all:
		<T extends readonly Task.Result<unknown, unknown>[]>(
			tasks: readonly [...T],
			options?: { concurrency?: number; },
		): Task.Result<
			(T[number] extends infer InferredItem
				? (InferredItem extends Task<infer TaskResultPayload>
					? (TaskResultPayload extends { readonly kind: "Err"; } & { readonly error: infer TaskResultError; }
						? TaskResultError
						: never)
					: never)
				: never) | Aborted,
			{
				[K in keyof T]:
					(T[K] extends infer InferredItem
						? (InferredItem extends Task<infer TaskResultPayload>
							? (TaskResultPayload extends { readonly kind: "Ok"; } & { readonly value: infer TaskResultValue; }
								? TaskResultValue
								: never)
							: never)
						: never);
			}
		> =>
		(callerSignal) =>
			Deferred.from.Promise(
				new Promise<
					Result<
						(T[number] extends infer InferredItem
							? (InferredItem extends Task<infer TaskResultPayload>
								? (TaskResultPayload extends { readonly kind: "Err"; } & { readonly error: infer TaskResultError; }
									? TaskResultError
									: never)
								: never)
							: never) | Aborted,
						{
							[K in keyof T]:
								(T[K] extends infer InferredItem
									? (InferredItem extends Task<infer TaskResultPayload>
										? (TaskResultPayload extends { readonly kind: "Ok"; } & { readonly value: infer TaskResultValue; }
											? TaskResultValue
											: never)
										: never)
									: never);
						}
					>
				>((resolve) => {
					type AllE =
						| (T[number] extends infer InferredItem
							? (InferredItem extends Task<infer TaskResultPayload>
								? (TaskResultPayload extends { readonly kind: "Err"; } & { readonly error: infer TaskResultError; }
									? TaskResultError
									: never)
								: never)
							: never)
						| Aborted;
					type Results = {
						[K in keyof T]:
							(T[K] extends infer InferredItem
								? (InferredItem extends Task<infer TaskResultPayload>
									? (TaskResultPayload extends { readonly kind: "Ok"; } & { readonly value: infer TaskResultValue; }
										? TaskResultValue
										: never)
									: never)
								: never);
					};

					if (callerSignal?.aborted) {
						resolve(CoreResult.make.err(Aborted.make(callerSignal.reason)));
						return;
					}

					const len = tasks.length;
					if (len === 0) {
						resolve(CoreResult.make.ok([] as unknown as Results));
						return;
					}

					const internalController = new AbortController();
					const activeSignal = internalController.signal;

					let isSettled = false;

					// oxlint-disable-next-line prefer-const
					let onCallerAbort: () => void;

					const settle = (result: Result<AllE, Results>): void => {
						isSettled = true;
						if (callerSignal) {
							callerSignal.removeEventListener("abort", onCallerAbort);
						}
						if (CoreResult.is.err(result)) {
							internalController.abort();
						}
						resolve(result);
					};

					onCallerAbort = () => {
						settle(CoreResult.make.err(Aborted.make(callerSignal!.reason)));
					};

					if (callerSignal) {
						callerSignal.addEventListener("abort", onCallerAbort, { once: true });
					}

					const results = new Array(len);
					let nextIndex = 0;
					let completedCount = 0;

					const concurrency = options?.concurrency;
					const maxConcurrency = concurrency === undefined
						? len
						: Number.isInteger(concurrency) && concurrency > 0
						? Math.min(concurrency, len)
						: 1;

					const worker = async (): Promise<void> => {
						// oxlint-disable-next-line no-unmodified-loop-condition
						while (nextIndex < len && !isSettled) {
							const idx = nextIndex++;
							const taskResult = await Deferred.to.Promise(tasks[idx](activeSignal));

							if (isSettled) {
								return;
							}

							if (CoreResult.is.err(taskResult)) {
								settle(taskResult as unknown as Result<AllE, Results>);
								return;
							}

							results[idx] = taskResult.value;
							completedCount++;
							if (completedCount === len) {
								settle(CoreResult.make.ok(results as unknown as Results));
								return;
							}
						}
					};

					const workers = new Array<Promise<void>>(maxConcurrency);
					for (let i = 0; i < maxConcurrency; i++) {
						workers[i] = worker();
					}
				}),
			),

	/**
	 * Runs every task in parallel and settles with the first success, hedging against slow or
	 * failing alternatives.
	 *
	 * - Every task starts immediately, each on a signal linked to the caller's, so a winner can
	 *   cancel the losers through the same cooperative path as `Task.Result.timeout`.
	 * - The first `Ok` settles the run with that value; every remaining task's signal aborts and
	 *   its late settlement is observed and ignored — no unhandled rejections.
	 * - When every task settles `Err`, the run settles `Err` with a frozen tuple of all errors in
	 *   input order — deterministic for the caller, typed per position.
	 * - If the caller's signal is already aborted, returns `Aborted` immediately without starting
	 *   work; an abort during execution cancels every task and settles with `Aborted`.
	 * - An empty input settles `Err` with an empty tuple — there is no success to wait for.
	 *
	 * @see {@link Task | Task.Result.all} to require every task to succeed instead of taking the first success.
	 * @see {@link Task | Task.Result.recover} for sequential fallback, which pays each provider's full
	 *     latency before the next starts rather than racing them.
	 *
	 * @example
	 * ```ts
	 * type ChargeError = { readonly provider: "stripe" | "adyen"; readonly message: string };
	 *
	 * const charge = Task.Result.any([
	 *   chargeWith("stripe", order), // Task.Result<ChargeError, Receipt>
	 *   chargeWith("adyen", order),  // Task.Result<ChargeError, Receipt>
	 * ]);
	 *
	 * const outcome = await charge();
	 * if (Result.is.ok(outcome)) {
	 *   // the first provider to authorize; the other request was aborted
	 * } else if (!("kind" in outcome.error)) {
	 *   // every provider failed, in input order
	 * }
	 * ```
	 */
	any:
		<T extends readonly Task.Result<unknown, unknown>[]>(
			tasks: readonly [...T],
		): Task.Result<
			({
				readonly [ErrKey in keyof T]:
					(T[ErrKey] extends infer InferredItem
						? (InferredItem extends Task<infer TaskResultPayload>
							? (TaskResultPayload extends { readonly kind: "Err"; } & { readonly error: infer TaskResultError; }
								? TaskResultError
								: never)
							: never)
						: never);
			}) | Aborted,
			({
				[ValueKey in keyof T]:
					(T[ValueKey] extends infer InferredItem
						? (InferredItem extends Task<infer TaskResultPayload>
							? (TaskResultPayload extends { readonly kind: "Ok"; } & { readonly value: infer TaskResultValue; }
								? TaskResultValue
								: never)
							: never)
						: never);
			}[number])
		> =>
		(callerSignal) =>
			Deferred.from.Promise(
				new Promise<
					Result<
						({
							readonly [ErrKey in keyof T]:
								(T[ErrKey] extends infer InferredItem
									? (InferredItem extends Task<infer TaskResultPayload>
										? (TaskResultPayload extends { readonly kind: "Err"; } & { readonly error: infer TaskResultError; }
											? TaskResultError
											: never)
										: never)
									: never);
						}) | Aborted,
						({
							[ValueKey in keyof T]:
								(T[ValueKey] extends infer InferredItem
									? (InferredItem extends Task<infer TaskResultPayload>
										? (TaskResultPayload extends { readonly kind: "Ok"; } & { readonly value: infer TaskResultValue; }
											? TaskResultValue
											: never)
										: never)
									: never);
						}[number])
					>
				>((resolve) => {
					if (callerSignal?.aborted) {
						resolve(CoreResult.make.err(Aborted.make(callerSignal.reason)));
						return;
					}

					const len = tasks.length;
					if (len === 0) {
						resolve(
							CoreResult.make.err(
								Object.freeze(
									[],
								) as unknown as ({
									readonly [ErrKey in keyof T]:
										(T[ErrKey] extends infer InferredItem
											? (InferredItem extends Task<infer TaskResultPayload>
												? (TaskResultPayload extends { readonly kind: "Err"; } & { readonly error: infer TaskResultError; }
													? TaskResultError
													: never)
												: never)
											: never);
								}),
							),
						);
						return;
					}

					const controllers = new Array<AbortController | undefined>(len);
					const taskSettled = new Array<boolean>(len);
					const errors = new Array(len);
					let errCount = 0;
					let isSettled = false;

					// oxlint-disable-next-line prefer-const
					let onCallerAbort: () => void;

					const settle = (
						result: Result<
							({
								readonly [ErrKey in keyof T]:
									(T[ErrKey] extends infer InferredItem
										? (InferredItem extends Task<infer TaskResultPayload>
											? (TaskResultPayload extends { readonly kind: "Err"; } & { readonly error: infer TaskResultError; }
												? TaskResultError
												: never)
											: never)
										: never);
							}) | Aborted,
							({
								[ValueKey in keyof T]:
									(T[ValueKey] extends infer InferredItem
										? (InferredItem extends Task<infer TaskResultPayload>
											? (TaskResultPayload extends { readonly kind: "Ok"; } & { readonly value: infer TaskResultValue; }
												? TaskResultValue
												: never)
											: never)
										: never);
							}[number])
						>,
					): void => {
						isSettled = true;
						if (callerSignal) {
							callerSignal.removeEventListener("abort", onCallerAbort);
						}
						// Only tasks that started and have not settled are aborted — the winner keeps its
						// signal alive, and a task that never launched has no controller to abort.
						for (let i = 0; i < len; i++) {
							if (!taskSettled[i]) {
								controllers[i]?.abort();
							}
						}
						resolve(result);
					};

					onCallerAbort = () => {
						settle(CoreResult.make.err(Aborted.make(callerSignal!.reason)));
					};

					if (callerSignal) {
						callerSignal.addEventListener("abort", onCallerAbort, { once: true });
					}

					const onSettled = (index: number) => (res: Result<unknown, unknown>): void => {
						taskSettled[index] = true;
						if (isSettled) {
							return; // a late settlement from an aborted loser is observed and ignored
						}
						if (CoreResult.is.ok(res)) {
							settle(
								CoreResult.make.ok(res.value) as Result<
									({
										readonly [ErrKey in keyof T]:
											(T[ErrKey] extends infer InferredItem
												? (InferredItem extends Task<infer TaskResultPayload>
													? (TaskResultPayload extends { readonly kind: "Err"; } & { readonly error: infer TaskResultError; }
														? TaskResultError
														: never)
													: never)
												: never);
									}) | Aborted,
									({
										[ValueKey in keyof T]:
											(T[ValueKey] extends infer InferredItem
												? (InferredItem extends Task<infer TaskResultPayload>
													? (TaskResultPayload extends { readonly kind: "Ok"; } & { readonly value: infer TaskResultValue; }
														? TaskResultValue
														: never)
													: never)
												: never);
									}[number])
								>,
							);
							return;
						}
						errors[index] = res.error;
						errCount++;
						if (errCount === len) {
							settle(
								CoreResult.make.err(
									Object.freeze(
										errors,
									) as unknown as ({
										readonly [ErrKey in keyof T]:
											(T[ErrKey] extends infer InferredItem
												? (InferredItem extends Task<infer TaskResultPayload>
													? (TaskResultPayload extends { readonly kind: "Err"; } & { readonly error: infer TaskResultError; }
														? TaskResultError
														: never)
													: never)
												: never);
									}),
								),
							);
						}
					};

					for (let i = 0; i < len; i++) {
						// A factory may cancel the caller synchronously; work after that point must never
						// start, so the launch loop stops as soon as the run has settled.
						if (isSettled) {
							break;
						}
						const controller = new AbortController();
						controllers[i] = controller;
						void Deferred.to.Promise(tasks[i](controller.signal)).then(onSettled(i));
					}
				}),
			),

	/**
	 * Runs a list of fallible tasks in parallel and collects all outcomes (`Ok` and `Err`)
	 * without short-circuiting on failure.
	 *
	 * @example
	 * ```ts
	 * const results = await Task.Result.allSettled([task1, task2, task3])();
	 * // [Ok(val1), Err(err2), Ok(val3)]
	 * ```
	 */
	allSettled: <T extends readonly Task.Result<unknown, unknown>[]>(
		tasks: readonly [...T],
	): Task<
		{
			[K in keyof T]:
				(T[K] extends infer InferredItem ? (InferredItem extends Task<infer TaskResultPayload> ? TaskResultPayload : never)
					: never);
		}
	> => Task.all<T>(tasks),

	/**
	 * Narrows the Ok value with a predicate or type guard. If the predicate returns false,
	 * converts the value to an Err using onFail.
	 *
	 * @example
	 * ```ts
	 * pipe(
	 *   Task.Result.make.ok(42),
	 *   Task.Result.ensure(n => n > 50, () => "too small")
	 * ); // Task.Result resolving to Err("too small")
	 * ```
	 */
	ensure:
		(<A, const E2 = never, S extends Task.Result<unknown, unknown> = Task.Result<unknown, unknown>>(
			predicate: Predicate<
				(([Task.Result<unknown, unknown>] extends [S] ? true : false) extends true ? A
					: (S extends infer InferredItem
						? (InferredItem extends Task<infer TaskResultPayload>
							? (TaskResultPayload extends { readonly kind: "Ok"; } & { readonly value: infer TaskResultValue; }
								? TaskResultValue
								: never)
							: never)
						: never))
			>,
			onFail: (
				value: ([Task.Result<unknown, unknown>] extends [S] ? true : false) extends true ? A
					: (S extends infer InferredItem
						? (InferredItem extends Task<infer TaskResultPayload>
							? (TaskResultPayload extends { readonly kind: "Ok"; } & { readonly value: infer TaskResultValue; }
								? TaskResultValue
								: never)
							: never)
						: never),
			) => E2,
		) =>
		<E1 = never>(
			task:
				& S
				& Task.Result<
					E1,
					(([Task.Result<unknown, unknown>] extends [S] ? true : false) extends true ? A
						: NoInfer<
							(S extends infer InferredItem
								? (InferredItem extends Task<infer TaskResultPayload>
									? (TaskResultPayload extends { readonly kind: "Ok"; } & { readonly value: infer TaskResultValue; }
										? TaskResultValue : never)
									: never)
								: never)
						>)
				>,
		): Task.Result<
			E1 | E2,
			(([Task.Result<unknown, unknown>] extends [S] ? true : false) extends true ? A
				: (S extends infer InferredItem
					? (InferredItem extends Task<infer TaskResultPayload>
						? (TaskResultPayload extends { readonly kind: "Ok"; } & { readonly value: infer TaskResultValue; }
							? TaskResultValue
							: never)
						: never)
					: never))
		> =>
		(signal) =>
			Deferred.from.Promise(
				Deferred.to.Promise((task as unknown as Task.Result<
					E1,
					(([Task.Result<unknown, unknown>] extends [S] ? true : false) extends true ? A
						: (S extends infer InferredItem
							? (InferredItem extends Task<infer TaskResultPayload>
								? (TaskResultPayload extends { readonly kind: "Ok"; } & { readonly value: infer TaskResultValue; }
									? TaskResultValue
									: never)
								: never)
							: never))
				>)(signal)).then(CoreResult.ensure<
					(([Task.Result<unknown, unknown>] extends [S] ? true : false) extends true ? A
						: (S extends infer InferredItem
							? (InferredItem extends Task<infer TaskResultPayload>
								? (TaskResultPayload extends { readonly kind: "Ok"; } & { readonly value: infer TaskResultValue; }
									? TaskResultValue
									: never)
								: never)
							: never)),
					E2
				>(predicate, onFail)),
			)) as unknown as {
				<
					A,
					B
						extends (([Task.Result<unknown, unknown>] extends [S] ? true : false) extends true ? A
							: (S extends infer InferredItem
								? (InferredItem extends Task<infer TaskResultPayload>
									? (TaskResultPayload extends { readonly kind: "Ok"; } & { readonly value: infer TaskResultValue; }
										? TaskResultValue : never)
									: never)
								: never)),
					const E2 = never,
					S extends Task.Result<unknown, unknown> = Task.Result<unknown, unknown>,
				>(
					refinement: Refinement<
						(([Task.Result<unknown, unknown>] extends [S] ? true : false) extends true ? A
							: (S extends infer InferredItem
								? (InferredItem extends Task<infer TaskResultPayload>
									? (TaskResultPayload extends { readonly kind: "Ok"; } & { readonly value: infer TaskResultValue; }
										? TaskResultValue
										: never)
									: never)
								: never)),
						B
					>,
					onFail: (
						value: ([Task.Result<unknown, unknown>] extends [S] ? true : false) extends true ? A
							: (S extends infer InferredItem
								? (InferredItem extends Task<infer TaskResultPayload>
									? (TaskResultPayload extends { readonly kind: "Ok"; } & { readonly value: infer TaskResultValue; }
										? TaskResultValue
										: never)
									: never)
								: never),
					) => E2,
				): <E1 = never>(
					task:
						& S
						& Task.Result<
							E1,
							(([Task.Result<unknown, unknown>] extends [S] ? true : false) extends true ? A
								: NoInfer<
									(S extends infer InferredItem
										? (InferredItem extends Task<infer TaskResultPayload>
											? (TaskResultPayload extends { readonly kind: "Ok"; } & { readonly value: infer TaskResultValue; }
												? TaskResultValue
												: never)
											: never)
										: never)
								>)
						>,
				) => Task.Result<E1 | E2, B>;
				<A, const E2 = never, S extends Task.Result<unknown, unknown> = Task.Result<unknown, unknown>>(
					predicate: (
						value: ([Task.Result<unknown, unknown>] extends [S] ? true : false) extends true ? A
							: (S extends infer InferredItem
								? (InferredItem extends Task<infer TaskResultPayload>
									? (TaskResultPayload extends { readonly kind: "Ok"; } & { readonly value: infer TaskResultValue; }
										? TaskResultValue
										: never)
									: never)
								: never),
					) => boolean,
					onFail: (
						value: ([Task.Result<unknown, unknown>] extends [S] ? true : false) extends true ? A
							: (S extends infer InferredItem
								? (InferredItem extends Task<infer TaskResultPayload>
									? (TaskResultPayload extends { readonly kind: "Ok"; } & { readonly value: infer TaskResultValue; }
										? TaskResultValue
										: never)
									: never)
								: never),
					) => E2,
				): <E1 = never>(
					task:
						& S
						& Task.Result<
							E1,
							(([Task.Result<unknown, unknown>] extends [S] ? true : false) extends true ? A
								: NoInfer<
									(S extends infer InferredItem
										? (InferredItem extends Task<infer TaskResultPayload>
											? (TaskResultPayload extends { readonly kind: "Ok"; } & { readonly value: infer TaskResultValue; }
												? TaskResultValue
												: never)
											: never)
										: never)
								>)
						>,
				) => Task.Result<
					E1 | E2,
					(([Task.Result<unknown, unknown>] extends [S] ? true : false) extends true ? A
						: (S extends infer InferredItem
							? (InferredItem extends Task<infer TaskResultPayload>
								? (TaskResultPayload extends { readonly kind: "Ok"; } & { readonly value: infer TaskResultValue; }
									? TaskResultValue
									: never)
								: never)
							: never))
				>;
			},

	/**
	 * Maps both the Err and Ok channels simultaneously.
	 *
	 * @example
	 * ```ts
	 * pipe(
	 *   Task.Result.make.ok(42),
	 *   Task.Result.mapBoth(
	 *     (err: string) => new Error(err),
	 *     (n: number) => n * 2
	 *   )
	 * ); // Task.Result resolving to Ok(84)
	 * ```
	 */
	mapBoth:
		<E1, E2, A, B, S extends Task.Result<unknown, unknown> = Task.Result<unknown, unknown>>(
			onErr: (
				error:
					& E1
					& (S extends infer InferredItem
						? (InferredItem extends Task<infer TaskResultPayload>
							? (TaskResultPayload extends { readonly kind: "Err"; } & { readonly error: infer TaskResultError; }
								? TaskResultError
								: never)
							: never)
						: never),
			) => E2,
			onOk: (
				value:
					& A
					& (S extends infer InferredItem
						? (InferredItem extends Task<infer TaskResultPayload>
							? (TaskResultPayload extends { readonly kind: "Ok"; } & { readonly value: infer TaskResultValue; }
								? TaskResultValue
								: never)
							: never)
						: never),
			) => B,
		) =>
		(
			task:
				& S
				& Task.Result<
					NoInfer<
						& E1
						& (S extends infer InferredItem
							? (InferredItem extends Task<infer TaskResultPayload>
								? (TaskResultPayload extends { readonly kind: "Err"; } & { readonly error: infer TaskResultError; }
									? TaskResultError
									: never)
								: never)
							: never)
					>,
					NoInfer<
						& A
						& (S extends infer InferredItem
							? (InferredItem extends Task<infer TaskResultPayload>
								? (TaskResultPayload extends { readonly kind: "Ok"; } & { readonly value: infer TaskResultValue; }
									? TaskResultValue
									: never)
								: never)
							: never)
					>
				>,
		): Task.Result<E2, B> =>
		(signal) =>
			Deferred.from.Promise(
				Deferred.to.Promise(
					(task as unknown as Task.Result<
						& E1
						& (S extends infer InferredItem
							? (InferredItem extends Task<infer TaskResultPayload>
								? (TaskResultPayload extends { readonly kind: "Err"; } & { readonly error: infer TaskResultError; }
									? TaskResultError
									: never)
								: never)
							: never),
						& A
						& (S extends infer InferredItem
							? (InferredItem extends Task<infer TaskResultPayload>
								? (TaskResultPayload extends { readonly kind: "Ok"; } & { readonly value: infer TaskResultValue; }
									? TaskResultValue
									: never)
								: never)
							: never)
					>)(signal),
				).then(CoreResult.mapBoth(onErr, onOk)),
			),
};

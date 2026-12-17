import {
	type Awaitable,
	isNonEmptyArr,
	type KindErrorsOf,
	type KindValueOf,
	type MatchReturn,
	type NonEmptyArr,
	type SourceParam,
	type SourceValue,
	type TaskValue,
} from "../internal/InternalTypes";
import { Deferred } from "./Deferred.ts";
import { type Maybe, Maybe as CoreMaybe } from "./Maybe.ts";
import type { Predicate } from "./Predicate.ts";
import { type Result } from "./Result.ts";
import { Task } from "./Task.ts";
import { type Validation, Validation as CoreValidation } from "./Validation.ts";

const makePassed = <A>(value: A): Task.Validation<never, A> => Task.make(CoreValidation.make.passed(value));

const makeFailed = <const E>(error: E): Task.Validation<E, never> => Task.make(CoreValidation.make.failed(error));

const makeFailedAll = <E>(errors: NonEmptyArr<E>): Task.Validation<E, never> =>
	Task.make(CoreValidation.make.failedAll(errors));

type FieldKeys<T> = T extends unknown ? keyof T : never;
type TaskValidationErrOf<T> = KindErrorsOf<TaskValue<T>, "Failed">;
type TaskValidationValueOf<T> = KindValueOf<TaskValue<T>, "Passed">;
type TaskValidationValueFor<S extends Task.Validation<unknown, unknown>, A> = SourceValue<
	S,
	Task.Validation<unknown, unknown>,
	TaskValidationValueOf<S>,
	A
>;
type TaskValidationValueParam<S extends Task.Validation<unknown, unknown>, A> = SourceParam<
	S,
	Task.Validation<unknown, unknown>,
	TaskValidationValueOf<S>,
	A
>;
type TaskValidationErrFor<S extends Task.Validation<unknown, unknown>, Fallback> = SourceValue<
	S,
	Task.Validation<unknown, unknown>,
	TaskValidationErrOf<S>,
	Fallback
>;
type TaskValidationErrParam<S extends Task.Validation<unknown, unknown>, E, Fallback> = SourceParam<
	S,
	Task.Validation<unknown, unknown>,
	E & TaskValidationErrOf<S>,
	Fallback
>;
type TaskValidationFieldsOf<T> = T extends object ? T[keyof T] : never;
export type TaskValidationStructOutput<T> = T extends unknown
	? StructSimplify<
		& {
			[
				K in keyof T as {} extends Record<K, unknown> ? never : undefined extends T[K] ? never : K
			]: TaskValidationValueOf<T[K]>;
		}
		& {
			[
				K in keyof T as {} extends Record<K, unknown> ? K : undefined extends T[K] ? K : never
			]?: TaskValidationValueOf<NonNullable<T[K]>>;
		}
	>
	: never;
type StructSimplify<T> = { [K in keyof T]: T[K]; };

const matchTaskValidationCases =
	<E, A, B>(cases: { passed: (value: A) => B; failed: (errors: NonEmptyArr<E>) => B; }) =>
	(task: Task.Validation<E, A>): Task<Awaited<B>> => Task.map(CoreValidation.match<E, A, B>(cases))(task);

// Handlers that cannot share one return type — an async branch beside a sync one, or an input
// that is a choice between a passed-only and a failed-only task — infer each handler on its own
// and widen to the union of their resolved returns. The channels come from the whole input task,
// not from one branch.
// The input type leads the parameter list, so an explicit `<E, A, B>` call fails this overload's
// constraint and resolves on the shared-return overload below.
function matchTaskValidation<S extends Task.Validation<unknown, unknown>, const B1, const B2>(
	cases: {
		passed: (value: TaskValidationValueOf<S>) => B1;
		failed: (errors: NonEmptyArr<TaskValidationErrOf<S>>) => B2;
	},
): (task: S) => Task<Awaited<MatchReturn<[B1, B2]>>>;
// Standalone mappers carry their channel types on annotated handler parameters, so infer each
// channel and each return from the cases object instead of trying to reverse-infer the source.
function matchTaskValidation<E, A, const B1, const B2>(
	cases: { passed: (value: A) => B1; failed: (errors: NonEmptyArr<E>) => B2; },
): (task: Task.Validation<E, A>) => Task<Awaited<MatchReturn<[B1, B2]>>>;
function matchTaskValidation<E, A, B>(
	cases: { passed: (value: A) => B; failed: (errors: NonEmptyArr<E>) => B; },
): (task: Task.Validation<E, A>) => Task<Awaited<B>>;
function matchTaskValidation(cases: any): any {
	return matchTaskValidationCases(cases);
}

function matchValueTaskValidation<S extends Task.Validation<unknown, unknown>, const B1, const B2>(
	task: S,
	cases: {
		passed: (value: TaskValidationValueOf<S>) => B1;
		failed: (errors: NonEmptyArr<TaskValidationErrOf<S>>) => B2;
	},
): Task<Awaited<MatchReturn<[B1, B2]>>>;
function matchValueTaskValidation(task: Task.Validation<any, any>, cases: any): any {
	return matchTaskValidationCases(cases)(task);
}

export const TaskValidation = {
	make: {
		/**
		 * Wraps a value in a passed Task.Validation.
		 *
		 * @example
		 * ```ts
		 * const task = Task.Validation.make.passed(42);
		 * const res = await task(); // Passed(42)
		 * ```
		 */
		passed: makePassed,

		/**
		 * Creates a failed Task.Validation with a single error.
		 *
		 * @example
		 * ```ts
		 * const task = Task.Validation.make.failed("invalid");
		 * const res = await task(); // Failed(["invalid"])
		 * ```
		 */
		failed: makeFailed,

		/**
		 * Creates a failed Task.Validation from a non-empty array of errors.
		 *
		 * The parameter is `NonEmptyArr<E>`: narrow a plain error array with `Arr.is.nonEmpty`
		 * before calling.
		 *
		 * @see {@link Task.Validation.make.failed} to fail with a single error.
		 *
		 * @example
		 * ```ts
		 * const task = Task.Validation.make.failedAll(["err1", "err2"]);
		 * const res = await task(); // Failed(["err1", "err2"])
		 * ```
		 */
		failedAll: makeFailedAll,
	},

	// --- from ---
	from: {
		/**
		 * Lifts a Validation into a Task.Validation.
		 *
		 * @example
		 * ```ts
		 * Task.Validation.from.Validation(Validation.make.passed(42));
		 * ```
		 */
		Validation: <E = never, A = never>(validation: Validation<E, A>): Task.Validation<E, A> => Task.make(validation),

		/**
		 * Creates a Task.Validation from a nullable value.
		 * If the value is null or undefined, returns Failed with the error from onNull.
		 * Otherwise, returns Passed.
		 *
		 * @example
		 * ```ts
		 * Task.Validation.from.nullable(() => "missing")(42);   // resolves to Passed(42)
		 * Task.Validation.from.nullable(() => "missing")(null); // resolves to Failed(["missing"])
		 * ```
		 */
		nullable: <const E>(onNull: () => E) => <A>(value: A): Task.Validation<E, NonNullable<A>> => () =>
			Deferred.from.Promise(
				Promise.resolve(
					value === null || value === undefined
						? CoreValidation.make.failed(onNull())
						: CoreValidation.make.passed(value as NonNullable<A>),
				),
			),

		/**
		 * Creates a Task.Validation from a Maybe.
		 * Some becomes Passed, None becomes Failed with the error from onNone.
		 *
		 * @example
		 * ```ts
		 * Task.Validation.from.Maybe(() => "empty")(Maybe.make.some(42)); // resolves to Passed(42)
		 * Task.Validation.from.Maybe(() => "empty")(Maybe.make.none());   // resolves to Failed(["empty"])
		 * ```
		 */
		Maybe: <const E>(onNone: () => E) => <A>(maybe: Maybe<A>): Task.Validation<E, A> => () =>
			Deferred.from.Promise(
				Promise.resolve(
					CoreMaybe.is.none(maybe) ? CoreValidation.make.failed(onNone()) : CoreValidation.make.passed(maybe.value),
				),
			),

		/**
		 * Creates a Task.Validation from a Result.
		 * Ok becomes Passed, Err(e) becomes Failed([e]).
		 *
		 * @example
		 * ```ts
		 * Task.Validation.from.Result(Result.make.ok(42));     // resolves to Passed(42)
		 * Task.Validation.from.Result(Result.make.err("bad")); // resolves to Failed(["bad"])
		 * ```
		 */
		Result: <E = never, A = never>(result: Result<E, A>): Task.Validation<E, A> =>
			Task.make(CoreValidation.from.Result(result)),
	},

	// --- to ---
	to: {
		/**
		 * Converts a `Task.Validation` to a `Task.Result`, combining accumulated errors using `combineErrors`.
		 * `Passed(a)` becomes `Ok(a)`; `Failed(errors)` becomes `Err(combineErrors(errors))`.
		 *
		 * @example
		 * ```ts
		 * Task.Validation.to.Result((errors) => errors.join(", "))(validationTask);
		 * ```
		 */
		Result:
			<E1, E2>(combineErrors: (errors: NonEmptyArr<E1>) => E2) =>
			<A = unknown>(task: Task.Validation<E1, A>): Task.Result<E2, A> =>
				Task.map(CoreValidation.to.Result<E1, E2>(combineErrors))(task),

		/**
		 * Converts a `Task.Validation` to a `Task.Maybe`.
		 * `Passed(a)` becomes `Some(a)`; `Failed(errors)` becomes `None` (errors are discarded).
		 *
		 * @example
		 * ```ts
		 * Task.Validation.to.Maybe(validationTask);
		 * ```
		 */
		Maybe: <E, A>(task: Task.Validation<E, A>): Task.Maybe<A> => Task.map(CoreValidation.to.Maybe<E, A>)(task),
	},

	/**
	 * Creates a Task.Validation from a thunk returning a value or a Promise that may throw or reject.
	 * Catches any errors and transforms them using the `onError` function into a Failed validation.
	 * The thunk optionally receives an `AbortSignal` forwarded from the call site.
	 *
	 * The thunk's result is assimilated by native promise resolution, so an async thunk reports the
	 * value the consumer receives.
	 *
	 * @example
	 * ```ts
	 * const loadConfig = Task.Validation.tryCatch(
	 *   (signal) => configStore.get("default", { signal }),
	 *   { onError: (e) => `Failed to load config: ${e}` }
	 * );
	 * ```
	 */
	tryCatch:
		<const E, A>(
			fn: (signal?: AbortSignal) => Awaitable<A>,
			options: { onError: (error: unknown) => E; },
		): Task.Validation<E, Awaited<A>> =>
		(signal) =>
			Deferred.from.Promise(
				globalThis.Promise.resolve().then(() => fn(signal)) // Native promise resolution unwraps the thunk's thenable before the value lands
					// inside `Passed`.
					.then((value) => CoreValidation.make.passed(value as Awaited<A>)).catch((error) =>
						CoreValidation.make.failed<E>(options.onError(error))
					),
			),

	/**
	 * Transforms the success value inside a Task.Validation.
	 *
	 * @see {@link Task.Validation.mapError} to transform accumulated errors.
	 * @see {@link Task.Validation.apply} to combine multiple validations in parallel.
	 *
	 * @example
	 * ```ts
	 * pipe(
	 *   Task.Validation.make.passed(5),
	 *   Task.Validation.map(n => n * 2),
	 * ); // Task.Validation resolving to Passed(10)
	 * ```
	 */
	map:
		<A, B, S extends Task.Validation<unknown, unknown> = Task.Validation<unknown, unknown>>(
			transform: (value: A & TaskValidationValueOf<S>) => B,
		) =>
		<E = never>(task: S & Task.Validation<E, NoInfer<A & TaskValidationValueOf<S>>>): Task.Validation<E, B> =>
			Task.map(CoreValidation.map<A & TaskValidationValueOf<S>, B>(transform))(
				task as unknown as Task.Validation<E, A & TaskValidationValueOf<S>>,
			),

	/**
	 * Applies a function wrapped in a Task.Validation to a value wrapped in a
	 * Task.Validation. Both Tasks run in parallel and errors from both sides
	 * are accumulated.
	 *
	 * @see {@link Task.Validation.struct} to combine multiple validations into a record.
	 *
	 * @example
	 * ```ts
	 * pipe(
	 *   Task.Validation.make.passed((name: string) => (age: number) => ({ name, age })),
	 *   Task.Validation.apply(validateName(name)),
	 *   Task.Validation.apply(validateAge(age))
	 * )();
	 * ```
	 */
	apply:
		<E2 = never, A = never>(taskValidationValue: Task.Validation<E2, A>) =>
		<B, E1 = never>(taskValidationFunction: Task.Validation<E1, (value: A) => B>): Task.Validation<E1 | E2, B> =>
		(signal) =>
			Deferred.from.Promise(
				Promise.all([Deferred.to.Promise(taskValidationFunction(signal)), Deferred.to.Promise(taskValidationValue(signal))])
					.then(([vf, va]) => CoreValidation.apply(va)(vf)),
			),

	/**
	 * Pattern matches on a Task.Validation, returning a Task of the result.
	 * Promise-returning handlers yield their resolved values.
	 *
	 * The curried form infers payload types inside `pipe`; a standalone curried mapper requires
	 * annotated handler parameters. Handlers that return unrelated types widen to the union of
	 * their returns, so a sync branch beside an async one needs no annotation.
	 *
	 * @see {@link Task.Validation.matchValue} to dispatch on a Task directly and return the union
	 * of handler returns.
	 *
	 * @example
	 * ```ts
	 * pipe(
	 *   validateForm(input),
	 *   Task.Validation.match({
	 *     passed: data => save(data),
	 *     failed: errors => showErrors(errors)
	 *   })
	 * )();
	 * ```
	 */
	match: matchTaskValidation,

	/**
	 * Dispatches on a Task.Validation value directly, returning a Task of the union of handler
	 * returns.
	 * Promise-returning handlers yield their resolved values.
	 *
	 * Dispatches on the value itself, which suits direct elimination outside pipelines
	 * (render bodies, one-off branches); use {@link Task.Validation.match} inside `pipe`. The
	 * returned Task stays lazy.
	 *
	 * @example
	 * ```ts
	 * const label = Task.Validation.matchValue(validateForm(input), {
	 *   passed: data => data,
	 *   failed: errors => errors,
	 * }); // Task resolving to the union of handler returns
	 * ```
	 */
	matchValue: matchValueTaskValidation,

	/**
	 * Returns the success value or a default value if the Task.Validation is failed.
	 * The default can be a different type, widening the result to `Task<Awaited<A | B>>`.
	 *
	 * @example
	 * ```ts
	 * pipe(
	 *   Task.Validation.make.failed("invalid"),
	 *   Task.Validation.getOrElse(() => 0),
	 * ); // Task resolving to 0
	 * ```
	 */
	getOrElse:
		<B>(fallback: () => B) =>
		<S extends Task.Validation<unknown, unknown> = Task.Validation<unknown, unknown>>(
			task: S,
		): Task<Awaited<TaskValidationValueOf<S> | B>> =>
		(signal) =>
			Deferred.from.Promise(
				Deferred.to.Promise((task as unknown as Task.Validation<unknown, TaskValidationValueOf<S>>)(signal)).then(
					CoreValidation.getOrElse<B>(fallback),
				),
			),

	/**
	 * Executes a side effect on the success value without changing the Task.Validation.
	 * Useful for logging or debugging.
	 *
	 * @see {@link Task.Validation.tapError} to perform a side effect on accumulated errors.
	 *
	 * @example
	 * ```ts
	 * pipe(
	 *   Task.Validation.make.passed(42),
	 *   Task.Validation.tap(n => console.log("Validated:", n)),
	 * );
	 * ```
	 */
	tap:
		<A, S extends Task.Validation<unknown, unknown> = Task.Validation<unknown, unknown>>(
			sideEffect: (value: A & TaskValidationValueOf<S>) => void,
		) =>
		<E = never>(
			task: S & Task.Validation<E, NoInfer<A & TaskValidationValueOf<S>>>,
		): Task.Validation<E, A & TaskValidationValueOf<S>> =>
			Task.map(CoreValidation.tap<A & TaskValidationValueOf<S>>(sideEffect))(
				task as unknown as Task.Validation<E, A & TaskValidationValueOf<S>>,
			),

	/**
	 * Recovers from a Failed state by providing a fallback Task.Validation.
	 * The fallback receives the accumulated error list so callers can inspect which errors occurred.
	 * The fallback can produce a different success type or resolve with a different error type.
	 *
	 * @see {@link Task.Validation.recoverUnless} to conditionally recover based on accumulated errors.
	 *
	 * @example
	 * ```ts
	 * pipe(
	 *   Task.Validation.make.failed("missing"),
	 *   Task.Validation.recover(() => Task.Validation.make.passed("default")),
	 * ); // Task.Validation resolving to Passed("default")
	 * ```
	 */
	recover:
		<E1, B, E2 = never>(fallback: (errors: NonEmptyArr<E1>) => Task.Validation<E2, B>) =>
		<A = never>(task: Task.Validation<E1, A>): Task.Validation<E2, A | B> =>
			Task.chain((validation: Validation<E1, A>) =>
				CoreValidation.is.passed(validation) ? Task.make(validation as Validation<E2, A | B>) : fallback(validation.errors)
			)(task as Task<Validation<E1, A>>),

	/**
	 * Recovers from a Failed state unless the predicate `isBlocked` returns true for any accumulated error.
	 *
	 * @see {@link Predicate} to build reusable error tests from combinators.
	 * The fallback receives the accumulated errors and can produce a different success type, widening the result to `Task.Validation<E1 | E2, A | B>`.
	 *
	 * @see {@link Task.Validation.recover} for unconditional error recovery.
	 *
	 * @example
	 * ```ts
	 * pipe(
	 *   validationTask,
	 *   Task.Validation.recoverUnless(
	 *     (error) => error === "fatal",
	 *     (errors) => Task.Validation.make.passed(`fallback after ${errors.length} errors`)
	 *   )
	 * );
	 * ```
	 */
	recoverUnless:
		<E1, B, E2 = never, S extends Task.Validation<unknown, unknown> = Task.Validation<unknown, unknown>>(
			isBlocked: Predicate<E1 & TaskValidationErrOf<S>>,
			fallback: (errors: NonEmptyArr<E1 & TaskValidationErrOf<S>>) => Task.Validation<E2, B>,
		) =>
		<Ex extends E1 = E1, A = never>(
			task: S & Task.Validation<TaskValidationErrParam<S, E1, Ex>, TaskValidationValueParam<S, A>>,
		): Task.Validation<TaskValidationErrFor<S, Ex> | E2, TaskValidationValueFor<S, A> | B> =>
			Task.chain((validation: Validation<TaskValidationErrFor<S, Ex>, TaskValidationValueFor<S, A>>) =>
				CoreValidation.is.passed(validation)
					? Task.make(validation as Validation<TaskValidationErrFor<S, Ex> | E2, TaskValidationValueFor<S, A> | B>)
					: CoreValidation.is.failed(validation)
							&& !validation.errors.some(isBlocked as (error: TaskValidationErrFor<S, Ex>) => boolean)
					? fallback(validation.errors as unknown as NonEmptyArr<E1 & TaskValidationErrOf<S>>)
					: Task.make(
						validation as unknown as Validation<TaskValidationErrFor<S, Ex> | E2, TaskValidationValueFor<S, A> | B>,
					)
			)(
				task as unknown as Task<Validation<TaskValidationErrFor<S, Ex>, TaskValidationValueFor<S, A>>>,
			) as unknown as Task.Validation<TaskValidationErrFor<S, Ex> | E2, TaskValidationValueFor<S, A> | B>,

	/**
	 * Transforms all accumulated errors inside a Task.Validation.
	 *
	 * @see {@link Task.Validation.map} to transform the success value.
	 *
	 * @example
	 * ```ts
	 * pipe(
	 *   Task.Validation.make.failed("oops"),
	 *   Task.Validation.mapError(e => e.toUpperCase())
	 * ); // Task.Validation(Failed(["OOPS"]))
	 * ```
	 */
	mapError:
		<E, F, S extends Task.Validation<unknown, unknown> = Task.Validation<unknown, unknown>>(
			transform: (error: E & TaskValidationErrOf<S>) => F,
		) =>
		<Ex extends E = E, A = never>(
			task: S & Task.Validation<TaskValidationErrParam<S, E, Ex>, TaskValidationValueParam<S, A>>,
		): Task.Validation<F, TaskValidationValueFor<S, A>> =>
			Task.map<
				Validation<TaskValidationErrFor<S, Ex>, TaskValidationValueFor<S, A>>,
				Validation<F, TaskValidationValueFor<S, A>>
			>(CoreValidation.mapError<TaskValidationErrFor<S, Ex>, F>(transform as (error: TaskValidationErrFor<S, Ex>) => F))(
				task as unknown as Task.Validation<TaskValidationErrFor<S, Ex>, TaskValidationValueFor<S, A>>,
			),

	/**
	 * Executes a side effect on the accumulated errors without changing the Task.Validation.
	 *
	 * @see {@link Task.Validation.tap} to perform a side effect on the success value.
	 *
	 * @example
	 * ```ts
	 * pipe(
	 *   Task.Validation.make.failed("invalid name"),
	 *   Task.Validation.tapError(errs => logger.error(errs))
	 * );
	 * ```
	 */
	tapError:
		<E, S extends Task.Validation<unknown, unknown> = Task.Validation<unknown, unknown>>(
			sideEffect: (errors: NonEmptyArr<E & TaskValidationErrOf<S>>) => void,
		) =>
		<Ex extends E = E, A = never>(
			task: S & Task.Validation<TaskValidationErrParam<S, E, Ex>, TaskValidationValueParam<S, A>>,
		): Task.Validation<TaskValidationErrFor<S, Ex>, TaskValidationValueFor<S, A>> =>
			Task.map(
				CoreValidation.tapError<TaskValidationErrFor<S, Ex>>(
					sideEffect as (errors: NonEmptyArr<TaskValidationErrFor<S, Ex>>) => void,
				),
			)(task as unknown as Task.Validation<TaskValidationErrFor<S, Ex>, TaskValidationValueFor<S, A>>),

	/**
	 * Combines a record of Task.Validations into a single Task.Validation of a record. Own string and symbol keys are processed in key order; inherited fields are not supported.
	 * Evaluates fields in parallel and accumulates all validation errors. A field whose value is `undefined` is skipped and typed optional in the output record.
	 * An input typed with an index signature — `Record<string, Task.Validation<...>>` — types every
	 * output field optional, because the dictionary does not promise which keys are present.
	 *
	 * @example
	 * ```ts
	 * Task.Validation.struct({
	 *   name: Task.Validation.make.passed("Alice"),
	 *   age: Task.Validation.make.passed(30)
	 * }); // Task.Validation({ name: "Alice", age: 30 })
	 * ```
	 */
	struct:
		<T extends object = {}>(
			fields: T & { readonly [K in FieldKeys<T>]?: Task.Validation<unknown, unknown> | undefined; },
		): Task.Validation<TaskValidationErrOf<TaskValidationFieldsOf<T>>, TaskValidationStructOutput<T>> =>
		(signal) =>
			Deferred.from.Promise((() => {
				type E = TaskValidationErrOf<TaskValidationFieldsOf<T>>;
				type R = TaskValidationStructOutput<T>;
				const keys = Reflect.ownKeys(fields).filter((key) => (fields as Record<PropertyKey, unknown>)[key] !== undefined);
				const len = keys.length;
				const promises = new Array<Promise<Validation<unknown, unknown>>>(len);
				for (let i = 0; i < len; i++) {
					promises[i] = Deferred.to.Promise((fields[keys[i] as keyof T] as Task.Validation<unknown, unknown>)(signal));
				}
				return Promise.all(promises).then((results) => {
					const record = {} as R;
					const errors: E[] = [];
					for (let i = 0; i < len; i++) {
						const res = results[i];
						if (CoreValidation.is.passed(res)) {
							record[keys[i] as keyof R] = res.value as R[keyof R];
						} else {
							for (let j = 0; j < res.errors.length; j++) {
								errors.push(res.errors[j] as E);
							}
						}
					}
					return (isNonEmptyArr(errors)
						? CoreValidation.make.failedAll(errors)
						: CoreValidation.make.passed(record)) as Validation<E, R>;
				});
			})()),

	/**
	 * Executes a `Task.Validation` with an optional signal, returning `Deferred<Validation<E, A>>`.
	 * Use as a terminal step in a `pipe` chain.
	 *
	 * @example
	 * ```ts
	 * const result = await pipe(
	 *   Task.Validation.make.passed(42),
	 *   Task.Validation.run(),
	 * );
	 * ```
	 */
	run: (signal?: AbortSignal) => <E = never, A = never>(task: Task.Validation<E, A>): Deferred<Validation<E, A>> =>
		task(signal),
};

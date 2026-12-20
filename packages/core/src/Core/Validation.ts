// =============================================================================
// Imports
// =============================================================================
import { isNonEmptyArr, type MatchReturn } from "../internal/InternalTypes";
import { type Maybe, Maybe as CoreMaybe } from "./Maybe.ts";
import type { Predicate } from "./Predicate.ts";
import type { Refinement } from "./Refinement.ts";
import { type Result, Result as CoreResult } from "./Result.ts";

// =============================================================================
// Types
// =============================================================================
/**
 * Validation represents a value that is either passed with a success value,
 * or failed with accumulated errors.
 * Unlike Result, Validation can accumulate multiple errors instead of short-circuiting.
 *
 * Use Validation when you need to collect all errors (e.g., form validation).
 * Use Result when you want to fail fast on the first error.
 *
 * @example
 * ```ts
 * const validateName = (name: string): Validation<string, string> =>
 *   name.length > 0 ? Validation.make.passed(name) : Validation.make.failed("Name is required");
 *
 * const validateAge = (age: number): Validation<string, number> =>
 *   age >= 0 ? Validation.make.passed(age) : Validation.make.failed("Age must be positive");
 *
 * // Accumulates all errors using apply
 * pipe(
 *   Validation.make.passed((name: string) => (age: number) => ({ name, age })),
 *   Validation.apply(validateName("")),
 *   Validation.apply(validateAge(-1))
 * );
 * // Failed(["Name is required", "Age must be positive"])
 * ```
 */
export type Validation<E, A> = Validation.Passed<A> | Validation.Failed<E>;

export namespace Validation {
	/** A validation that succeeded, holding the checked value. */
	export type Passed<A> = { readonly kind: "Passed"; } & { readonly value: A; };
	/** A validation that failed with one or more errors. */
	export type Failed<E> = { readonly kind: "Failed"; } & { readonly errors: readonly [E, ...E[]]; };
	/** Per-field error lists collected by `Validation.keyed`. */
	export type KeyedErrors<T, E = unknown> = { readonly [K in keyof T]?: readonly [E, ...E[]]; };
	/** Per-field validation outcomes keyed by input field. */
	export type KeyedResult<T, E> = { readonly [K in keyof T]: Validation<E, T[K]>; };
	/** Extracts the input type a validator function accepts. */
	export type ValidatorInput<V> = V extends (value: infer A) => unknown ? A : never;
	/** The input object a keyed validator schema accepts, inferred from its validators. */
	export type KeyedInput<Validators> = { readonly [K in keyof Validators]: ValidatorInput<Validators[K]>; };
	/** The per-field validation outcomes a keyed validator schema produces. */
	export type KeyedResultOf<Validators> = {
		readonly [K in keyof Validators]: Validators[K] extends (value: any) => infer R ? R : never;
	};
}

// =============================================================================
// Private Helpers & Variant Constructors
// =============================================================================
const makePassed = <A>(value: A): Validation.Passed<A> => ({ kind: "Passed", value });
const makeFailed = <const E>(error: E): Validation.Failed<E> => ({ kind: "Failed", errors: [error] });
const makeFailedAll = <E>(errors: readonly [E, ...E[]]): Validation.Failed<E> => ({
	kind: "Failed",
	errors: errors.slice() as unknown as readonly [E, ...E[]],
});

const isPassed = <E, A>(validation: Validation<E, A>): validation is Validation.Passed<A> =>
	validation.kind === "Passed";
const isFailed = <E, A>(validation: Validation<E, A>): validation is Validation.Failed<E> =>
	validation.kind === "Failed";

// =============================================================================
// Combinators
// =============================================================================
// The combine-errors function and the direct Validation input share one callable. The return type
// switches on the supplied argument: a combine-errors function resolves to the curried converter,
// while a Validation resolves to the Result directly. Keeping one non-overloaded callable lets
// `pipe(validation, Validation.to.Result)` infer both channels from the piped value, and the
// leading `E1`/`E2` parameters keep explicit generic calls (`to.Result<E1, E2>(combineErrors)`)
// working.
function toResult<
	E1,
	E2 = never,
	Arg extends ((errors: readonly [never, ...never[]]) => unknown) | Validation<unknown, unknown> = (
		errors: readonly [E1, ...E1[]],
	) => E2,
>(
	arg: Arg,
): [Arg] extends [(errors: readonly [infer ErrorFirst, ...infer ErrorRest]) => infer CombinedError]
	? <A = never>(validation: Validation<ErrorFirst | ErrorRest[number], A>) => CoreResult<CombinedError, A>
	: [Arg] extends [Validation<infer ValidationError, infer ValidationValue>]
		? CoreResult<readonly [ValidationError, ...ValidationError[]], ValidationValue>
	: never
{
	if (typeof arg === "function") {
		return (<A = never>(validation: Validation<E1, A>): CoreResult<E2, A> =>
			isPassed(validation)
				? CoreResult.make.ok(validation.value)
				: CoreResult.make.err((arg as (errors: readonly [E1, ...E1[]]) => E2)(validation.errors))) as unknown as ([
					Arg,
				] extends [(errors: readonly [infer ErrorFirst, ...infer ErrorRest]) => infer CombinedError]
					? <A = never>(validation: Validation<ErrorFirst | ErrorRest[number], A>) => CoreResult<CombinedError, A>
					: [Arg] extends [Validation<infer ValidationError, infer ValidationValue>]
						? CoreResult<readonly [ValidationError, ...ValidationError[]], ValidationValue>
					: never);
	}
	const validation = arg as Validation<E1, unknown>;
	return (isPassed(validation)
		? CoreResult.make.ok(validation.value)
		: CoreResult.make.err(validation.errors)) as unknown as ([Arg] extends
			[(errors: readonly [infer ErrorFirst, ...infer ErrorRest]) => infer CombinedError]
			? <A = never>(validation: Validation<ErrorFirst | ErrorRest[number], A>) => CoreResult<CombinedError, A>
			: [Arg] extends [Validation<infer ValidationError, infer ValidationValue>]
				? CoreResult<readonly [ValidationError, ...ValidationError[]], ValidationValue>
			: never);
}

function apply<E2 = never, A = never>(
	validationValue: Validation<E2, A>,
): <B, E1 = never>(validationFunction: Validation<E1, (value: A) => B>) => Validation<E1 | E2, B> {
	return <B, E1 = never>(validationFunction: Validation<E1, (value: A) => B>): Validation<E1 | E2, B> => {
		if (isPassed(validationFunction)) {
			return isPassed(validationValue) ? makePassed(validationFunction.value(validationValue.value)) : validationValue;
		}
		if (isPassed(validationValue)) {
			return validationFunction;
		}
		return makeFailedAll([...validationFunction.errors, ...validationValue.errors]);
	};
}

function makeKeyed<const Validators extends Record<PropertyKey, (value: any) => Validation<any, any>>>(
	validators: Validators,
): (input: Validation.KeyedInput<Validators>) => Validation.KeyedResultOf<Validators>;
function makeKeyed<T extends object, E = unknown>(
	validators: { readonly [K in keyof T]: (val: T[K]) => Validation<E, T[K]>; },
): (input: T) => Validation.KeyedResult<T, E>;
function makeKeyed(validators: Record<PropertyKey, (value: any) => Validation<any, any>>) {
	return (input: Record<PropertyKey, unknown>): Record<PropertyKey, Validation<any, any>> => {
		const out: Record<PropertyKey, Validation<any, any>> = {};
		for (const key of Reflect.ownKeys(validators)) {
			out[key] = validators[key](input[key]);
		}
		return out;
	};
}

// =============================================================================
// Public Export
// =============================================================================
const matchValidationCases =
	<E, A, B>(cases: { passed: (value: A) => B; failed: (errors: readonly [E, ...E[]]) => B; }) =>
	(validation: Validation<E, A>): B =>
		isPassed(validation) ? cases.passed(validation.value) : cases.failed(validation.errors);

// Handlers that cannot share one return type — an async branch beside a sync one, or an input
// that is a choice between a Passed-only and a Failed-only Validation — infer each handler on its
// own and widen to the union of their returns. The channels come from the whole input.
// Each handler return is inferred through `const`, so object-literal discriminants survive, then
// normalized so arrays stay mutable and top-level primitive literals widen.
// The input type leads the parameter list, so an explicit `<E, A, B>` call fails this overload's
// constraint and resolves on the shared-return overload below.
function matchValidation<S extends Validation<unknown, unknown>, const B1, const B2>(
	cases: {
		passed: (
			value: S extends { readonly kind: "Passed"; } & { readonly value: infer ValuePayload; } ? ValuePayload : never,
		) => B1;
		failed: (
			errors: readonly [
				(S extends { readonly kind: "Failed"; } & { readonly errors: readonly [infer ErrorFirst, ...infer ErrorRest]; }
					? ErrorFirst | ErrorRest[number]
					: never),
				...(S extends { readonly kind: "Failed"; } & { readonly errors: readonly [infer ErrorFirst, ...infer ErrorRest]; }
					? ErrorFirst | ErrorRest[number]
					: never)[],
			],
		) => B2;
	},
): (validation: S) => MatchReturn<[B1, B2]>;
// Standalone mappers carry their channel types on annotated handler parameters, so infer each
// channel and each return from the cases object instead of trying to reverse-infer the source.
function matchValidation<E, A, const B1, const B2>(
	cases: { passed: (value: A) => B1; failed: (errors: readonly [E, ...E[]]) => B2; },
): (validation: Validation<E, A>) => MatchReturn<[B1, B2]>;
function matchValidation<E, A, const B>(
	cases: { passed: (value: A) => B; failed: (errors: readonly [E, ...E[]]) => B; },
): (validation: Validation<E, A>) => MatchReturn<[B]>;
function matchValidation(cases: any): any {
	return matchValidationCases(cases);
}

function matchValueValidation<S extends Validation<unknown, unknown>, const B1, const B2>(
	validation: S,
	cases: {
		passed: (
			value: S extends { readonly kind: "Passed"; } & { readonly value: infer ValuePayload; } ? ValuePayload : never,
		) => B1;
		failed: (
			errors: readonly [
				(S extends { readonly kind: "Failed"; } & { readonly errors: readonly [infer ErrorFirst, ...infer ErrorRest]; }
					? ErrorFirst | ErrorRest[number]
					: never),
				...(S extends { readonly kind: "Failed"; } & { readonly errors: readonly [infer ErrorFirst, ...infer ErrorRest]; }
					? ErrorFirst | ErrorRest[number]
					: never)[],
			],
		) => B2;
	},
): MatchReturn<[B1, B2]>;
function matchValueValidation(validation: Validation<any, any>, cases: any): any {
	return matchValidationCases(cases)(validation);
}

export const Validation = {
	make: {
		/**
		 * Wraps a value in a passed Validation.
		 *
		 * @example
		 * ```ts
		 * Validation.make.passed(42); // Passed(42)
		 * ```
		 */
		passed: makePassed,

		/**
		 * Creates a failed Validation from a single error.
		 *
		 * @example
		 * ```ts
		 * Validation.make.failed("Invalid input");
		 * ```
		 */
		failed: makeFailed,

		/**
		 * Creates a failed Validation from a non-empty array of errors.
		 *
		 * The parameter is a non-empty readonly error array: narrow a plain error array with `Arr.is.nonEmpty`
		 * before calling, and return a passed value when the array is empty.
		 *
		 * @see {@link Validation | Validation.make.failed} to fail with a single error.
		 *
		 * @example
		 * ```ts
		 * const errors: string[] = collectErrors(input);
		 * const validation = Arr.is.nonEmpty(errors)
		 *   ? Validation.make.failedAll(errors)
		 *   : Validation.make.passed(input);
		 * ```
		 */
		failedAll: makeFailedAll,
	},

	is: {
		/**
		 * Type guard that checks if a Validation is passed.
		 *
		 * @see {@link Validation | Validation.is.failed} to check if a Validation is failed.
		 *
		 * @example
		 * ```ts
		 * const v = Validation.make.passed(42);
		 * if (Validation.is.passed(v)) {
		 *   console.log(v.value); // 42
		 * }
		 * ```
		 */
		passed: isPassed,

		/**
		 * Type guard that checks if a Validation is failed.
		 *
		 * @see {@link Validation | Validation.is.passed} to check if a Validation is passed.
		 *
		 * @example
		 * ```ts
		 * const v = Validation.make.failed("invalid");
		 * if (Validation.is.failed(v)) {
		 *   console.log(v.errors); // ["invalid"]
		 * }
		 * ```
		 */
		failed: isFailed,
	},

	/**
	 * Creates a Validation from a synchronous thunk that may throw.
	 * Catches any errors and transforms them using the `onError` function into a Failed validation.
	 *
	 * @example
	 * ```ts
	 * const result = Validation.tryCatch(
	 *   () => JSON.parse(rawString),
	 *   { onError: (error) => `Parse error: ${error}` }
	 * );
	 * ```
	 */
	tryCatch: <const E, A>(fn: () => A, options: { onError: (error: unknown) => E; }): Validation<E, A> => {
		try {
			return makePassed(fn());
		} catch (error) {
			return makeFailed(options.onError(error));
		}
	},

	// --- from ---
	from: {
		/**
		 * Creates a Validation from a predicate applied to a value.
		 * Returns Passed if the predicate passes, Failed from `onFalse` otherwise.
		 *
		 * @example
		 * ```ts
		 * const validateName = Validation.from.Predicate(
		 *   (s: string) => s.length > 0,
		 *   () => "Name is required"
		 * );
		 *
		 * validateName("Alice"); // Passed("Alice")
		 * validateName("");      // Failed(["Name is required"])
		 * ```
		 */
		Predicate:
			(<A, B extends A, const E>(predicate: Predicate<A>, onFalse: (value: A) => E) => (value: A): Validation<E, B> =>
				predicate(value) ? makePassed(value as unknown as B) : makeFailed(onFalse(value))) as {
					<A, B extends A, const E>(refinement: Refinement<A, B>, onFalse: (value: A) => E): (value: A) => Validation<E, B>;
					<A, const E>(predicate: Predicate<A>, onFalse: (value: A) => E): (value: A) => Validation<E, A>;
				},

		/**
		 * Creates a Validation from a nullable value.
		 * If the value is null or undefined, returns Failed with the error from onNull.
		 * Otherwise, returns Passed.
		 *
		 * @example
		 * ```ts
		 * pipe(null, Validation.from.nullable(() => "is null")); // Failed(["is null"])
		 * pipe(42, Validation.from.nullable(() => "is null"));   // Passed(42)
		 * ```
		 */
		nullable: <const E>(onNull: () => E) => <A>(value: A): Validation<E, NonNullable<A>> =>
			value === null || value === undefined ? makeFailed(onNull()) : makePassed(value as NonNullable<A>),

		/**
		 * Creates a Validation from a Maybe.
		 * If the Maybe is None, returns Failed with the error from onNone.
		 * Otherwise, returns Passed.
		 *
		 * @example
		 * ```ts
		 * pipe(Maybe.make.none(), Validation.from.Maybe(() => "is none")); // Failed(["is none"])
		 * pipe(Maybe.make.some(42), Validation.from.Maybe(() => "is none")); // Passed(42)
		 * ```
		 */
		Maybe: <const E>(onNone: () => E) => <A = never>(maybe: Maybe<A>): Validation<E, A> =>
			CoreMaybe.is.none(maybe) ? makeFailed(onNone()) : makePassed(maybe.value),

		/**
		 * Converts a `Result` to a `Validation`. `Ok` becomes `Passed`; `Err(e)` becomes `Failed([e])`.
		 *
		 * Useful when bridging from error-short-circuiting `Result` pipelines into
		 * error-accumulating `Validation` pipelines.
		 *
		 * @example
		 * ```ts
		 * Validation.from.Result(Result.make.ok(42));       // Passed(42)
		 * Validation.from.Result(Result.make.err("bad"));   // Failed(["bad"])
		 * ```
		 */
		Result: <A = never, E = never>(result: Result<E, A>): Validation<E, A> =>
			result.kind === "Ok" ? makePassed(result.value) : makeFailed(result.error),
	},

	/**
	 * Transforms the success value inside a Validation.
	 *
	 * @see {@link Validation.mapError} to transform accumulated errors.
	 * @see {@link Validation.apply} to combine multiple validations.
	 *
	 * @example
	 * ```ts
	 * pipe(Validation.make.passed(5), Validation.map((n: number) => n * 2)); // Passed(10)
	 * pipe(Validation.make.failed("oops"), Validation.map((n: number) => n * 2)); // Failed(["oops"])
	 * ```
	 */
	map: <A, B>(transform: (value: A) => B) => <E = never>(validation: Validation<E, A>): Validation<E, B> =>
		isPassed(validation) ? makePassed(transform(validation.value)) : validation,

	/**
	 * Transforms the error list inside a Validation.
	 *
	 * @see {@link Validation.map} to transform the success value.
	 *
	 * @example
	 * ```ts
	 * pipe(Validation.make.failed("oops"), Validation.mapError(e => e.toUpperCase())); // Failed(["OOPS"])
	 * ```
	 */
	mapError: <E, F>(transform: (error: E) => F) => <A = never>(validation: Validation<E, A>): Validation<F, A> => {
		if (isFailed(validation)) {
			const { errors } = validation;
			const len = errors.length;
			const mapped = new Array<F>(len);
			for (let i = 0; i < len; i++) {
				mapped[i] = transform(errors[i]);
			}
			return makeFailedAll(mapped as unknown as readonly [F, ...F[]]);
		}
		return validation;
	},

	/**
	 * Applies a function wrapped in a Validation to a value wrapped in a Validation.
	 * When both sides fail, concatenates their error lists in function-then-argument order.
	 *
	 * @see {@link Validation.struct} to combine record validations.
	 *
	 * @example
	 * ```ts
	 * const add = (a: number) => (b: number) => a + b;
	 * pipe(
	 *   Validation.make.passed(add),
	 *   Validation.apply(Validation.make.passed(5)),
	 *   Validation.apply(Validation.make.passed(3))
	 * ); // Passed(8)
	 *
	 * pipe(
	 *   Validation.make.passed(add),
	 *   Validation.apply(Validation.make.failed<string>("bad a")),
	 *   Validation.apply(Validation.make.failed<string>("bad b"))
	 * ); // Failed(["bad a", "bad b"])
	 * ```
	 */
	apply,

	/**
	 * Pattern matches on a Validation, returning the result of the matching case.
	 *
	 * The curried form infers payload types inside `pipe`; a standalone curried mapper requires
	 * annotated handler parameters. Inside `pipe`, handlers that return unrelated types widen to the
	 * union of their returns, so a sync branch beside an async one needs no annotation. A standalone
	 * mapper still needs a shared return type, unless one handler declares the union return.
	 *
	 * A readonly tuple returned from a handler (for example an `Object.freeze([...] as const)` constant) is widened to a mutable array type, so the result must not be mutated at runtime.
	 *
	 * @see {@link Validation.matchValue} to dispatch on a value directly and return the union of
	 * handler returns.
	 * @see {@link Validation.getOrElse} to extract the success value with a default fallback.
	 *
	 * @example
	 * ```ts
	 * pipe(
	 *   validation,
	 *   Validation.match({
	 *     passed: value => `Got ${value}`,
	 *     failed: errors => `Failed: ${errors.join(", ")}`
	 *   })
	 * );
	 * ```
	 */
	match: matchValidation,

	/**
	 * Dispatches on a Validation value directly, returning the union of handler returns.
	 *
	 * The matching handler runs immediately, which suits direct elimination outside pipelines
	 * (render bodies, one-off branches); use {@link Validation.match} inside `pipe`.
	 *
	 * @example
	 * ```ts
	 * const outcome = Validation.matchValue(validation, {
	 *   passed: value => value,
	 *   failed: errors => errors,
	 * }); // union of handler returns
	 * ```
	 *
	 * A readonly tuple returned from a handler (for example an `Object.freeze([...] as const)` constant) is widened to a mutable array type, so the result must not be mutated at runtime.
	 */
	matchValue: matchValueValidation,

	/**
	 * Returns the success value or a default value if the Validation is failed.
	 * The default can be a different type, widening the result to `A | B`.
	 *
	 * @see {@link Validation.match} to handle both the passed and failed cases.
	 *
	 * @example
	 * ```ts
	 * pipe(Validation.make.passed(5), Validation.getOrElse(() => 0)); // 5
	 * pipe(Validation.make.failed("oops"), Validation.getOrElse(() => 0)); // 0
	 * pipe(Validation.make.failed("oops"), Validation.getOrElse(() => null)); // null
	 * ```
	 */
	getOrElse: <B>(fallback: () => B) => <A = never, E = never>(validation: Validation<E, A>): A | B =>
		isPassed(validation) ? validation.value : fallback(),

	/**
	 * Executes a side effect on the success value without changing the Validation.
	 *
	 * @see {@link Validation.tapError} to perform a side effect on accumulated errors.
	 *
	 * @example
	 * ```ts
	 * pipe(
	 *   Validation.make.passed(5),
	 *   Validation.tap(n => console.log("Value:", n)),
	 *   Validation.map(n => n * 2)
	 * );
	 * ```
	 */
	tap: <A>(sideEffect: (value: A) => void) => <E = never>(validation: Validation<E, A>): Validation<E, A> => {
		if (isPassed(validation)) { sideEffect(validation.value); }
		return validation;
	},

	/**
	 * Executes a side effect on the accumulated errors without changing the Validation.
	 * Useful for logging or reporting validation failures.
	 *
	 * @see {@link Validation.tap} to perform a side effect on the success value.
	 *
	 * @example
	 * ```ts
	 * pipe(
	 *   Validation.make.failed("Name required"),
	 *   Validation.tapError(errors => console.error("validation failed:", errors)),
	 *   Validation.map(toUser)
	 * );
	 * ```
	 */
	tapError:
		<E>(sideEffect: (errors: readonly [E, ...E[]]) => void) =>
		<A = never>(validation: Validation<E, A>): Validation<E, A> => {
			if (isFailed(validation)) { sideEffect(validation.errors); }
			return validation;
		},

	/**
	 * Recovers from a Failed state by providing a fallback Validation.
	 * The fallback receives the accumulated error list so callers can inspect which errors occurred.
	 * The fallback can produce a different success type or resolve with a different error type.
	 *
	 * @see {@link Validation.recoverUnless} to conditionally recover based on accumulated errors.
	 */
	recover:
		<E1, B = never, E2 = never>(fallback: (errors: readonly [E1, ...E1[]]) => Validation<E2, B>) =>
		<A = never>(validation: Validation<E1, A>): Validation<E2, A | B> =>
			isPassed(validation) ? validation : fallback(validation.errors),

	/**
	 * Recovers from a Failed state unless `isBlocked` returns true for any of the accumulated errors.
	 *
	 * @see {@link Predicate} to build reusable error tests from combinators.
	 * The fallback can produce a different success type, widening the result to `Validation<E1 | E2, A | B>`.
	 *
	 * @see {@link Validation.recover} for unconditional error recovery.
	 *
	 * @example
	 * ```ts
	 * pipe(
	 *   Validation.make.failed("field-error"),
	 *   Validation.recoverUnless((e: string) => e === "fatal", () => Validation.make.passed(0))
	 * ); // Passed(0)
	 * ```
	 */
	recoverUnless:
		<E1, B = never, E2 = never>(
			isBlocked: Predicate<E1>,
			fallback: (errors: readonly [E1, ...E1[]]) => Validation<E2, B>,
		) =>
		<A = never>(validation: Validation<E1, A>): Validation<E1 | E2, A | B> => {
			if (isFailed(validation)) {
				const { errors } = validation;
				const len = errors.length;
				let blocked = false;
				for (let i = 0; i < len; i++) {
					if (isBlocked(errors[i])) {
						blocked = true;
						break;
					}
				}
				if (!blocked) {
					return fallback(errors);
				}
			}
			return validation;
		},

	// --- to ---
	to: {
		/**
		 * Converts a Validation to a Result.
		 * Passed becomes Ok.
		 * Direct call converts Failed to Err with a non-empty accumulated error list.
		 * Curried call converts Failed to Err with combined error `E2` via `combineErrors`.
		 *
		 * @example
		 * ```ts
		 * Validation.to.Result(Validation.make.passed(42));        // Ok(42)
		 * Validation.to.Result(Validation.make.failed("oops"));  // Err(["oops"])
		 * pipe(Validation.make.failed("oops"), Validation.to.Result(errors => errors.join(", "))); // Err("oops")
		 * ```
		 */
		Result: toResult,

		/**
		 * Converts a Validation to a Maybe. `Passed` becomes `Some`; `Failed` becomes `None`
		 * (errors are discarded).
		 *
		 * @example
		 * ```ts
		 * Validation.to.Maybe(Validation.make.passed(42));       // Some(42)
		 * Validation.to.Maybe(Validation.make.failed("bad"));  // None
		 * ```
		 */
		Maybe: <E = never, A = never>(validation: Validation<E, A>): Maybe<A> =>
			isPassed(validation) ? CoreMaybe.make.some(validation.value) : CoreMaybe.make.none(),
	},

	/**
	 * Combines a record of Validations into a single Validation of a record. Own string and symbol keys are processed in key order; inherited fields are not supported.
	 * Accumulates all failed branches' errors. A field whose value is `undefined` is skipped and
	 * typed optional in the output record. A key from an index signature is also typed optional in
	 * the output record.
	 *
	 * @example
	 * ```ts
	 * Validation.struct({
	 *   name: Validation.make.passed("Alice"),
	 *   age: Validation.make.passed(30)
	 * }); // Passed({ name: "Alice", age: 30 })
	 *
	 * Validation.struct({
	 *   name: Validation.make.failed("Name required"),
	 *   age: Validation.make.failed("Age must be >= 0")
	 * }); // Failed(["Name required", "Age must be >= 0"])
	 * ```
	 */
	struct: <T extends object = {}>(
		fields: T & { readonly [K in (T extends unknown ? keyof T : never)]?: Validation<unknown, unknown> | undefined; },
	): Validation<
		((T extends object ? T[keyof T] : never) extends infer FieldValue
			? FieldValue extends
				{ readonly kind: "Failed"; } & { readonly errors: readonly [infer ErrorFirst, ...infer ErrorRest]; }
				? ErrorFirst | ErrorRest[number]
			: never
			: never),
		T extends unknown ? {
				[
					SimplifiedKey in keyof (
						& {
							[
								FieldKey in keyof T as {} extends Record<FieldKey, unknown> ? never
									: undefined extends T[FieldKey] ? never : FieldKey
							]: T[FieldKey] extends infer FieldValue
								? FieldValue extends { readonly kind: "Passed"; } & { readonly value: infer ValuePayload; } ? ValuePayload
								: never
								: never;
						}
						& {
							[
								FieldKey in keyof T as {} extends Record<FieldKey, unknown> ? FieldKey
									: undefined extends T[FieldKey] ? FieldKey
									: never
							]?: NonNullable<T[FieldKey]> extends infer FieldValue
								? FieldValue extends { readonly kind: "Passed"; } & { readonly value: infer ValuePayload; } ? ValuePayload
								: never
								: never;
						}
					)
				]: (
					& {
						[
							FieldKey in keyof T as {} extends Record<FieldKey, unknown> ? never
								: undefined extends T[FieldKey] ? never : FieldKey
						]: T[FieldKey] extends infer FieldValue
							? FieldValue extends { readonly kind: "Passed"; } & { readonly value: infer ValuePayload; } ? ValuePayload
							: never
							: never;
					}
					& {
						[
							FieldKey in keyof T as {} extends Record<FieldKey, unknown> ? FieldKey
								: undefined extends T[FieldKey] ? FieldKey
								: never
						]?: NonNullable<T[FieldKey]> extends infer FieldValue
							? FieldValue extends { readonly kind: "Passed"; } & { readonly value: infer ValuePayload; } ? ValuePayload
							: never
							: never;
					}
				)[SimplifiedKey];
			}
			: never
	> => {
		type StructReturn = ReturnType<typeof Validation.struct<T>>;
		type ErrUnion = StructReturn extends infer U
			? U extends { readonly kind: "Failed"; readonly errors: readonly [infer ErrorFirst, ...infer ErrorRest]; }
				? ErrorFirst | ErrorRest[number]
			: never
			: never;
		type Out = StructReturn extends infer U
			? U extends { readonly kind: "Passed"; readonly value: infer ValuePayload; } ? ValuePayload : never
			: never;
		const record = {} as Out;
		const errors: ErrUnion[] = [];
		const keys = Reflect.ownKeys(fields);
		for (let i = 0; i < keys.length; i++) {
			const key = keys[i];
			const val = fields[key as keyof T] as Validation<unknown, unknown> | undefined;
			if (val === undefined) {
				continue;
			}
			if (isPassed(val)) {
				record[key as keyof Out] = val.value as Out[keyof Out];
			} else {
				for (let j = 0; j < val.errors.length; j++) {
					errors.push(val.errors[j] as ErrUnion);
				}
			}
		}
		return isNonEmptyArr(errors) ? makeFailedAll(errors) : makePassed(record);
	},

	keyed: {
		/**
		 * Creates a keyed validator function from a schema of field validators.
		 * Evaluates each validator against its corresponding field in the input object,
		 * returning a record where every key holds its own Validation outcome.
		 * Own string and symbol keys are processed; inherited fields are ignored.
		 *
		 * @example
		 * ```ts
		 * const validateUser = Validation.keyed.make({
		 *   name: (s: string) => s.length > 0 ? Validation.make.passed(s) : Validation.make.failed("Name required"),
		 *   age: (n: number) => n >= 18 ? Validation.make.passed(n) : Validation.make.failed("Must be 18+"),
		 * });
		 *
		 * const result = validateUser({ name: "", age: 16 });
		 * // { name: Failed(["Name required"]), age: Failed(["Must be 18+"]) }
		 * ```
		 */
		make: makeKeyed,

		is: {
			/**
			 * Type guard checking if every keyed field is Passed.
			 *
			 * @see {@link Validation | Validation.keyed.is.failed} to check if any keyed field failed.
			 *
			 * @example
			 * ```ts
			 * if (Validation.keyed.is.passed(results)) {
			 *   // results.name is Passed<string>, results.age is Passed<number>
			 * }
			 * ```
			 */
			passed: <T extends object, E>(
				keyed: { readonly [K in keyof T]: Validation<E, T[K]>; },
			): keyed is { readonly [K in keyof T]: Validation.Passed<T[K]>; } => {
				for (const key of Reflect.ownKeys(keyed) as (keyof T)[]) {
					if (keyed[key].kind !== "Passed") {
						return false;
					}
				}
				return true;
			},

			/**
			 * Checks if at least one keyed field is Failed.
			 *
			 * @see {@link Validation | Validation.keyed.is.passed} to check if all keyed fields passed.
			 *
			 * @example
			 * ```ts
			 * if (Validation.keyed.is.failed(results)) {
			 *   console.log("Validation errors occurred");
			 * }
			 * ```
			 */
			failed: <T extends object, E>(keyed: { readonly [K in keyof T]: Validation<E, T[K]>; }): boolean => {
				for (const key of Reflect.ownKeys(keyed) as (keyof T)[]) {
					if (keyed[key].kind === "Failed") {
						return true;
					}
				}
				return false;
			},
		},

		/**
		 * Extracts all validated field values if every field passed.
		 * Returns `Some(data)` if all passed, `None` if any field failed.
		 *
		 * @see {@link Validation | Validation.keyed.getErrors} to extract keyed field errors when failures occur.
		 *
		 * @example
		 * ```ts
		 * const passed = Validation.keyed.getPassed(results);
		 * // Some({ name: "Alice", age: 30 }) or None
		 * ```
		 */
		getPassed: <T extends object, E>(keyed: { readonly [K in keyof T]: Validation<E, T[K]>; }): Maybe<T> => {
			const out = {} as T;
			for (const key of Reflect.ownKeys(keyed) as (keyof T)[]) {
				const v = keyed[key];
				if (v.kind !== "Passed") {
					return CoreMaybe.make.none();
				}
				out[key] = v.value;
			}
			return CoreMaybe.make.some(out);
		},

		/**
		 * Extracts keyed field errors if any field failed.
		 * Symmetrical to `getPassed`: returns `Some(errors)` when there are failures,
		 * or `None` if every field passed.
		 *
		 * @see {@link Validation | Validation.keyed.getPassed} to extract keyed values when all fields pass.
		 *
		 * @example
		 * ```ts
		 * const errors = Validation.keyed.getErrors(results);
		 * // Some({ name: ["Name required"] }) or None
		 * ```
		 */
		getErrors: <T extends { readonly [K in keyof T]: Validation<unknown, unknown>; }>(
			keyed: T,
		): Maybe<
			Validation.KeyedErrors<
				{ [K in keyof T]: T[K] extends Validation<unknown, infer A> ? A : never; },
				T[keyof T] extends Validation<infer E, unknown> ? E : never
			>
		> => {
			type ErrUnion = T[keyof T] extends Validation<infer E, unknown> ? E : never;
			let hasFailed = false;
			const out: { [K in keyof T]?: readonly [ErrUnion, ...ErrUnion[]]; } = {};
			for (const key of Reflect.ownKeys(keyed) as (keyof T)[]) {
				const v = keyed[key];
				if (v.kind === "Failed") {
					hasFailed = true;
					out[key] = v.errors as readonly [ErrUnion, ...ErrUnion[]];
				}
			}
			return hasFailed ? CoreMaybe.make.some(out) : CoreMaybe.make.none();
		},
	},
};

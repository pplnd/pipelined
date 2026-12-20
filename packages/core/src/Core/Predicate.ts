import type { WidenedReturn } from "../internal/InternalTypes";
import type { Refinement } from "./Refinement.ts";

/**
 * A boolean-valued function over a type `A`.
 *
 * A `Predicate<A>` is the simpler sibling of `Refinement<A, B>`: it tests whether a
 * value satisfies a condition at runtime but carries no compile-time narrowing guarantee.
 * Use it when you need to combine, negate, or adapt boolean checks as first-class values
 * and do not require the extra type information that a `Refinement` provides.
 *
 * Every `Refinement<A, B>` is a `Predicate<A>` — convert with `Predicate.from.Refinement`
 * when you want to compose a narrowing check alongside plain predicates.
 *
 * @example
 * ```ts
 * const isAdult: Predicate<number> = n => n >= 18;
 * const isRetired: Predicate<number> = n => n >= 65;
 *
 * const isWorkingAge: Predicate<number> = pipe(
 *   isAdult,
 *   Predicate.and(Predicate.not(isRetired))
 * );
 *
 * isWorkingAge(30);  // true
 * isWorkingAge(15);  // false
 * isWorkingAge(70);  // false
 * ```
 */
export type Predicate<A> = (value: A) => boolean;

const fromRefinement = <A, B extends A>(refinement: Refinement<A, B>): Predicate<A> => refinement;

/**
 * Performs declarative conditional branching over `[predicate, handler]` pairs,
 * returning the handler result of the first matching predicate or evaluating the fallback.
 * Handlers returning unrelated types widen the result to the union of their returns, and a
 * branch pairing a `Refinement` with its handler narrows the handler's argument to the refined type.
 * Both hold for up to four branches; five or more branches need one shared handler return type and
 * lose the per-branch narrowing.
 *
 * @example
 * ```ts
 * const classifyNumber = Predicate.match(
 *   [
 *     [(n: number) => n < 0, () => "negative"],
 *     [(n: number) => n === 0, () => "zero"],
 *   ],
 *   () => "positive",
 * );
 * classifyNumber(-5); // "negative"
 * ```
 */
function match<A, const P1 extends Predicate<A>, R1, R2>(
	branches: readonly [readonly [P1 & Predicate<A>, (value: P1 extends Refinement<any, infer B> ? B : A) => R1]],
	fallback: (value: A) => R2,
): (value: A) => WidenedReturn<R1, R2>;
function match<A, const P1 extends Predicate<A>, R1, const P2 extends Predicate<A>, R2, R3>(
	branches: readonly [
		readonly [
			P1 & Predicate<A>,
			(value: P1 extends Refinement<any, infer B> ? B : A) => R1,
		],
		readonly [P2 & Predicate<A>, (value: P2 extends Refinement<any, infer B> ? B : A) => R2],
	],
	fallback: (value: A) => R3,
): (value: A) => WidenedReturn<R1, WidenedReturn<R2, R3>>;
function match<
	A,
	const P1 extends Predicate<A>,
	R1,
	const P2 extends Predicate<A>,
	R2,
	const P3 extends Predicate<A>,
	R3,
	R4,
>(
	branches: readonly [
		readonly [
			P1 & Predicate<A>,
			(value: P1 extends Refinement<any, infer B> ? B : A) => R1,
		],
		readonly [P2 & Predicate<A>, (value: P2 extends Refinement<any, infer B> ? B : A) => R2],
		readonly [P3 & Predicate<A>, (value: P3 extends Refinement<any, infer B> ? B : A) => R3],
	],
	fallback: (value: A) => R4,
): (value: A) => WidenedReturn<R1, WidenedReturn<R2, WidenedReturn<R3, R4>>>;
function match<
	A,
	const P1 extends Predicate<A>,
	R1,
	const P2 extends Predicate<A>,
	R2,
	const P3 extends Predicate<A>,
	R3,
	const P4 extends Predicate<A>,
	R4,
	R5,
>(
	branches: readonly [
		readonly [
			P1 & Predicate<A>,
			(value: P1 extends Refinement<any, infer B> ? B : A) => R1,
		],
		readonly [P2 & Predicate<A>, (value: P2 extends Refinement<any, infer B> ? B : A) => R2],
		readonly [P3 & Predicate<A>, (value: P3 extends Refinement<any, infer B> ? B : A) => R3],
		readonly [P4 & Predicate<A>, (value: P4 extends Refinement<any, infer B> ? B : A) => R4],
	],
	fallback: (value: A) => R5,
): (value: A) => WidenedReturn<R1, WidenedReturn<R2, WidenedReturn<R3, WidenedReturn<R4, R5>>>>;
function match<A, B>(
	branches: ReadonlyArray<readonly [Predicate<A>, (value: A) => B]>,
	fallback: (value: A) => B,
): (value: A) => B;
function match<A, B, C>(
	branches: ReadonlyArray<readonly [Predicate<A>, (value: A) => B]>,
	fallback: (value: A) => C,
): (value: A) => B | C;
function match(
	branches: ReadonlyArray<readonly [(value: unknown) => boolean, (value: unknown) => unknown]>,
	fallback: (value: unknown) => unknown,
): (value: unknown) => unknown {
	return (value: unknown): unknown => {
		for (let i = 0; i < branches.length; i++) {
			const [predicate, handler] = branches[i];
			if (predicate(value)) {
				return handler(value);
			}
		}
		return fallback(value);
	};
}

export const Predicate = {
	/**
	 * Negates a predicate: the result passes exactly when the original fails.
	 *
	 * @example
	 * ```ts
	 * const isBlank: Predicate<string> = s => s.trim().length === 0;
	 * const isNotBlank = Predicate.not(isBlank);
	 *
	 * isNotBlank("hello");  // true
	 * isNotBlank("   ");    // false
	 * ```
	 */
	not: <A>(predicate: Predicate<A>): Predicate<A> => (value) => !predicate(value),

	/**
	 * Combines two predicates with logical AND: passes only when both hold.
	 *
	 * Data-last — the first predicate is the data being piped.
	 *
	 * @example
	 * ```ts
	 * const isPositive: Predicate<number> = n => n > 0;
	 * const isEven: Predicate<number> = n => n % 2 === 0;
	 *
	 * const isPositiveEven: Predicate<number> = pipe(isPositive, Predicate.and(isEven));
	 *
	 * isPositiveEven(4);   // true
	 * isPositiveEven(3);   // false — positive but odd
	 * isPositiveEven(-2);  // false — even but not positive
	 * ```
	 */
	and: <A>(that: Predicate<A>) => <B extends A>(predicate: Predicate<B>): Predicate<B> => (value) =>
		predicate(value) && that(value),

	/**
	 * Combines two predicates with logical OR: passes when either holds.
	 *
	 * Data-last — the first predicate is the data being piped.
	 *
	 * @example
	 * ```ts
	 * const isChild: Predicate<number> = n => n < 13;
	 * const isSenior: Predicate<number> = n => n >= 65;
	 *
	 * const getsDiscount: Predicate<number> = pipe(isChild, Predicate.or(isSenior));
	 *
	 * getsDiscount(8);   // true
	 * getsDiscount(70);  // true
	 * getsDiscount(30);  // false
	 * ```
	 */
	or: <A>(that: Predicate<A>) => <B extends A>(predicate: Predicate<B>): Predicate<B> => (value) =>
		predicate(value) || that(value),

	/**
	 * Adapts a `Predicate<A>` to work on a different input type `B` by applying `transform`
	 * to extract the relevant `A` from a `B` before running the check.
	 *
	 * Data-last — the predicate is the data being piped; `transform` is the extractor.
	 *
	 * @example
	 * ```ts
	 * type User = { name: string; age: number };
	 *
	 * const isAdult: Predicate<number> = n => n >= 18;
	 *
	 * // Lift isAdult to work on Users by extracting the age field
	 * const isAdultUser: Predicate<User> = pipe(
	 *   isAdult,
	 *   Predicate.using((u: User) => u.age)
	 * );
	 *
	 * isAdultUser({ name: "Alice", age: 30 });  // true
	 * isAdultUser({ name: "Bob",   age: 15 });  // false
	 * ```
	 */
	using: <A, B>(transform: (value: B) => A) => (predicate: Predicate<A>): Predicate<B> => (value) =>
		predicate(transform(value)),

	/**
	 * Combines an array of predicates with AND: passes only when every predicate holds.
	 * Returns `true` for an empty array (vacuous truth).
	 *
	 * @example
	 * ```ts
	 * const checks: Predicate<string>[] = [
	 *   s => s.length > 0,
	 *   s => s.length <= 100,
	 *   s => !s.includes("<"),
	 * ];
	 *
	 * Predicate.all(checks)("hello");  // true
	 * Predicate.all(checks)("");       // false — too short
	 * Predicate.all(checks)("<b>");    // false — contains "<"
	 * Predicate.all([])("anything");   // true
	 * ```
	 */
	all: <A>(predicates: ReadonlyArray<Predicate<A>>): Predicate<A> => (value) => {
		for (let i = 0; i < predicates.length; i++) {
			if (!predicates[i](value)) {
				return false;
			}
		}
		return true;
	},

	/**
	 * Combines an array of predicates with OR: passes when at least one holds.
	 * Returns `false` for an empty array.
	 *
	 * @example
	 * ```ts
	 * const acceptedFormats: Predicate<string>[] = [
	 *   s => s.endsWith(".jpg"),
	 *   s => s.endsWith(".png"),
	 *   s => s.endsWith(".webp"),
	 * ];
	 *
	 * Predicate.any(acceptedFormats)("photo.jpg");   // true
	 * Predicate.any(acceptedFormats)("photo.gif");   // false
	 * Predicate.any([])("anything");                 // false
	 * ```
	 */
	any: <A>(predicates: ReadonlyArray<Predicate<A>>): Predicate<A> => (value) => {
		for (let i = 0; i < predicates.length; i++) {
			if (predicates[i](value)) {
				return true;
			}
		}
		return false;
	},

	// --- from ---
	from: {
		/**
		 * Converts a `Refinement<A, B>` into a `Predicate<A>`, discarding the compile-time
		 * narrowing. Use this when you want to combine a type guard with plain predicates
		 * using `and`, `or`, or `all`.
		 *
		 * This is a zero-cost runtime type cast.
		 *
		 * @see {@link Refinement | Refinement.to.Predicate} for the inverse converter under the Refinement namespace.
		 *
		 * @example
		 * ```ts
		 * type NonEmptyString = string & { readonly _tag: "NonEmpty" };
		 * const isNonEmpty: Refinement<string, NonEmptyString> =
		 *   Refinement.from.Predicate((s: string) => s.length > 0);
		 *
		 * const isValidUsername: Predicate<string> = pipe(
		 *   Predicate.from.Refinement(isNonEmpty),
		 *   Predicate.and((s: string) => s.length <= 20)
		 * );
		 *
		 * isValidUsername("alice");  // true
		 * isValidUsername("");       // false
		 * ```
		 */
		Refinement: fromRefinement,
	},

	match,
};

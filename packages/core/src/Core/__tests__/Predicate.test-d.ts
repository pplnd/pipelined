import { describe, expectTypeOf, it } from "vitest";
import { pipe } from "../../Composition/pipe.ts";
import { Predicate } from "../Predicate.ts";
import { Refinement } from "../Refinement.ts";

describe("Predicate type-level tests", () => {
	it("inspects combinators and adapters", () => {
		const isPositive: Predicate<number> = (n) => n > 0;
		const isEven: Predicate<number> = (n) => n % 2 === 0;

		expectTypeOf(Predicate.not(isPositive)).toEqualTypeOf<Predicate<number>>();
		expectTypeOf(pipe(isPositive, Predicate.and(isEven))).toEqualTypeOf<Predicate<number>>();
		expectTypeOf(pipe(isPositive, Predicate.or(isEven))).toEqualTypeOf<Predicate<number>>();

		type User = { age: number; };
		const isAdultUser = pipe((n: number) => n >= 18, Predicate.using((u: User) => u.age));

		expectTypeOf(isAdultUser).toEqualTypeOf<Predicate<User>>();

		expectTypeOf(Predicate.all([isPositive, isEven])).toEqualTypeOf<Predicate<number>>();
		expectTypeOf(Predicate.any([isPositive, isEven])).toEqualTypeOf<Predicate<number>>();

		const isString: Refinement<unknown, string> = Refinement.from.Predicate((x): x is string => typeof x === "string");

		expectTypeOf(Predicate.from.Refinement(isString)).toEqualTypeOf<Predicate<unknown>>();

		const classify = Predicate.match(
			[[(n: number) => n < 0, () => "negative"], [(n: number) => n === 0, () => "zero"]],
			() => "positive",
		);

		expectTypeOf(classify).toEqualTypeOf<(a: number) => string>();

		const classifyWidened = Predicate.match([[(n: number) => n > 0, () => "positive"]], () => null);

		expectTypeOf(classifyWidened).toEqualTypeOf<(a: number) => string | null>();
	});

	it("rejects mismatched types in combinators", () => {
		const isPositive: Predicate<number> = (n) => n > 0;
		const isString: Predicate<string> = (s) => s.length > 0;

		// @ts-expect-error cannot combine number predicate and string predicate
		expectTypeOf(pipe(isPositive, Predicate.and(isString))).toBeFunction();
	});

	it("and/or: accept a subtype predicate followed by a supertype predicate", () => {
		type Person = { readonly name: string; };
		type Employee = Person & { readonly salary: number; };
		const hasSalary: Predicate<Employee> = (value) => value.salary > 0;
		const hasName: Predicate<Person> = (value) => value.name.length > 0;

		expectTypeOf(pipe(hasSalary, Predicate.and(hasName))).toEqualTypeOf<Predicate<Employee>>();
		expectTypeOf(pipe(hasSalary, Predicate.or(hasName))).toEqualTypeOf<Predicate<Employee>>();
	});
});

describe("Predicate.match", () => {
	it("unifies complementary array results into one mutable array type", () => {
		const classify = Predicate.match([[(n: number) => n < 0, () => ["negative"]]], () => []);

		expectTypeOf(classify(5)).toEqualTypeOf<string[]>();
	});
});

describe("Predicate.match widening and refinement branches", () => {
	const isString = (value: unknown): value is string => typeof value === "string";
	const isNumber = (value: unknown): value is number => typeof value === "number";

	it("widens heterogeneous branch and fallback returns to their union", () => {
		const classify = Predicate.match(
			[[(n: number) => n < 0, () => "negative"], [(n: number) => n === 0, () => 0]],
			() => true,
		);

		expectTypeOf(classify).toEqualTypeOf<(value: number) => string | number | boolean>();
		expectTypeOf(classify(-1)).toEqualTypeOf<string | number | boolean>();
	});

	it("narrows each refinement branch handler to its refined type", () => {
		const refined = Predicate.match([[isString, (value) => value.length], [isNumber, (value) => value]], () => -1);

		expectTypeOf(refined).toEqualTypeOf<(value: unknown) => number>();

		const narrowKept = Predicate.match([
			[isString, (value) => value.toUpperCase()],
			[(value: unknown) => value === null, () => "null"],
		], () => 0);

		expectTypeOf(narrowKept).toEqualTypeOf<(value: unknown) => string | number>();
	});

	it("keeps explicit type arguments working on the homogeneous form", () => {
		const explicit = Predicate.match<number, string>(
			[[(n) => n < 0, () => "negative"], [(n) => n === 0, () => "zero"]],
			() => "positive",
		);

		expectTypeOf(explicit).toEqualTypeOf<(value: number) => string>();
	});

	it("widens more than two heterogeneous branches", () => {
		const four = Predicate.match([
			[isString, (value) => value.length],
			[isNumber, (value) => value],
			[(value: unknown) => value === null, () => "nil"],
			[(value: unknown) => value === true, () => false],
		], () => 0);

		expectTypeOf(four).toEqualTypeOf<(value: unknown) => string | number | boolean>();
	});
});

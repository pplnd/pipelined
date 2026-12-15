import { constTruthyBool } from "#test-utils";
import { expectTypeOf, test } from "vitest";
import { pipe } from "../../Composition/pipe.ts";
import { Maybe } from "../../Core/Maybe.ts";
import { Result } from "../../Core/Result.ts";
import { Rec } from "../Rec.ts";

test("is: guards empty and non-empty records", () => {
	const r: Readonly<Record<string, number>> = { a: 1 };

	expectTypeOf(Rec.is.empty(r)).toEqualTypeOf<boolean>();

	if (Rec.is.nonEmpty(r)) {
		expectTypeOf(r).toEqualTypeOf<Rec.NonEmpty<number>>();
	}
});

test("map, filterMap, mapWithKey, mapKeys, mapEntries: transforms record structures", () => {
	const r = { a: 1, b: 2 };

	const mapped = pipe(r, Rec.map((n) => n.toString()));

	expectTypeOf(mapped).toEqualTypeOf<Readonly<Record<"a" | "b", string>>>();

	const filterMapped = pipe(r, Rec.filterMap((n) => (n > 1 ? Maybe.make.some(n.toString()) : Maybe.make.none())));

	expectTypeOf(filterMapped).toEqualTypeOf<Readonly<Record<string, string>>>();

	const mappedKey = pipe(r, Rec.mapWithKey((k, v) => `${k}:${v}`));

	expectTypeOf(mappedKey).toEqualTypeOf<Readonly<Record<"a" | "b", string>>>();

	const mappedKeys = pipe(r, Rec.mapKeys((k) => k.toUpperCase()));

	expectTypeOf(mappedKeys).toEqualTypeOf<Readonly<Record<string, number>>>();

	const mappedEnts = pipe(r, Rec.mapEntries((k, v) => [k.toUpperCase(), v * 10] as const));

	expectTypeOf(mappedEnts).toEqualTypeOf<Readonly<Record<string, number>>>();
});

test("filter & filterWithKey: filters records", () => {
	const r = { a: 1, b: 2 };

	const filtered = pipe(r, Rec.filter((n) => n > 1));

	expectTypeOf(filtered).toEqualTypeOf<Readonly<Record<string, number>>>();

	const filteredKey = pipe(r, Rec.filterWithKey((k, v) => k === "a" && v > 0));

	expectTypeOf(filteredKey).toEqualTypeOf<Readonly<Record<string, number>>>();
});

test("lookup: retrieves value by key as Maybe", () => {
	const r: Readonly<Record<string, number>> = { a: 1, b: 2 };
	const found = pipe(r, Rec.lookup("a"));

	expectTypeOf(found).toEqualTypeOf<Maybe<number>>();
});

test("keys, values, entries, size: extracts properties and dimensions", () => {
	const r = { a: 1, b: "hello" };

	expectTypeOf(Rec.keys(r)).toEqualTypeOf<readonly ("a" | "b")[]>();
	expectTypeOf(Rec.values(r)).toEqualTypeOf<readonly (number | string)[]>();
	expectTypeOf(Rec.entries(r)).toEqualTypeOf<readonly (readonly ["a" | "b", number | string])[]>();
	expectTypeOf(Rec.size(r)).toEqualTypeOf<number>();
});

test("pick & omit: selects or removes key subsets", () => {
	const r = { a: 1, b: "two", c: true };

	const picked = pipe(r, Rec.pick("a", "b"));

	expectTypeOf(picked).toEqualTypeOf<{ a: number; b: string; }>();

	const omitted = pipe(r, Rec.omit("c"));

	expectTypeOf(omitted).toEqualTypeOf<{ a: number; b: string; }>();
});

test("merge & mergeWith: merges record structures", () => {
	const r1: Readonly<Record<string, number>> = { a: 1 };
	const r2: Readonly<Record<string, number>> = { b: 2 };

	const merged = pipe(r1, Rec.merge(r2));

	expectTypeOf(merged).toEqualTypeOf<Readonly<Record<string, number>>>();

	const mergedCustom = pipe(r1, Rec.mergeWith((a: number, b: number) => a + b)(r2));

	expectTypeOf(mergedCustom).toEqualTypeOf<Readonly<Record<string, number>>>();
});

test("compact: removes None values from Maybe record", () => {
	const r: Readonly<Record<string, Maybe<number>>> = { a: Maybe.make.some(1), b: Maybe.make.none() };
	const compacted = Rec.compact(r);

	expectTypeOf(compacted).toEqualTypeOf<Readonly<Record<string, number>>>();
});

test("groupBy: creates grouped record of arrays", () => {
	const items = ["apple", "banana", "avocado"];
	const grouped = pipe(items, Rec.groupBy((s) => s[0]));

	expectTypeOf(grouped).toEqualTypeOf<Readonly<Record<string, readonly string[]>>>();
});

test("traverse & sequence: maps or transposes effects over records", () => {
	const r = { a: "1", b: "2" };

	const travMaybe = pipe(r, Rec.traverse.Maybe((s) => Maybe.make.some(Number(s))));

	expectTypeOf(travMaybe).toEqualTypeOf<Maybe<Readonly<Record<string, number>>>>();

	const travResult = pipe(
		r,
		Rec.traverse.Result((s) => constTruthyBool() ? Result.make.ok(Number(s)) : Result.make.err("parse_err")),
	);

	expectTypeOf(travResult).toEqualTypeOf<Result<"parse_err", Readonly<Record<string, number>>>>();

	const seqMaybe = Rec.sequence.Maybe({ a: Maybe.make.some(1) });

	expectTypeOf(seqMaybe).toEqualTypeOf<Maybe<{ readonly a: number; }>>();

	const seqResult = Rec.sequence.Result({ a: constTruthyBool() ? Result.make.ok(1) : Result.make.err("err") });

	expectTypeOf(seqResult).toEqualTypeOf<Result<"err", { readonly a: number; }>>();
});

test("from.entries & to.Dict: converts between record and other structures", () => {
	const entries: readonly (readonly [string, number])[] = [["a", 1], ["b", 2]];
	const fromEntries = Rec.from.entries(entries);

	expectTypeOf(fromEntries).toEqualTypeOf<Readonly<Record<string, number>>>();

	const dict = Rec.to.Dict({ a: 1, b: 2 });

	expectTypeOf(dict).toEqualTypeOf<ReadonlyMap<"a" | "b", number>>();
});

test("NonEmpty: singleton, from.record, and combinators preserve branded non-empty type", () => {
	const singleton = Rec.NonEmpty.singleton("a", 42);

	expectTypeOf(singleton).toEqualTypeOf<Rec.NonEmpty<number, "a">>();

	const maybeNonEmpty = Rec.NonEmpty.from.record({ a: 1 });

	expectTypeOf(maybeNonEmpty).toEqualTypeOf<Maybe<Rec.NonEmpty<number, "a">>>();

	const keys = Rec.NonEmpty.keys(singleton);

	expectTypeOf(keys).toEqualTypeOf<readonly ["a", ..."a"[]]>();

	const vals = Rec.NonEmpty.values(singleton);

	expectTypeOf(vals).toEqualTypeOf<readonly [number, ...number[]]>();

	const reduced = pipe(singleton, Rec.NonEmpty.reduce((a, b) => a + b));

	expectTypeOf(reduced).toEqualTypeOf<number>();

	const mapped = pipe(singleton, Rec.NonEmpty.map((n) => n.toString()));

	expectTypeOf(mapped).toEqualTypeOf<Rec.NonEmpty<string, "a">>();

	const mappedKey = pipe(singleton, Rec.NonEmpty.mapWithKey((k, v) => `${k}:${v}`));

	expectTypeOf(mappedKey).toEqualTypeOf<Rec.NonEmpty<string, "a">>();
});

test("interface support and key soundness", () => {
	interface User {
		readonly name: string;
		readonly age: number;
	}
	const user: User = { name: "a", age: 1 };

	expectTypeOf(Rec.keys(user)).toEqualTypeOf<readonly ("name" | "age")[]>();
	expectTypeOf(Rec.entries(user)).toEqualTypeOf<readonly (readonly ["name" | "age", string | number])[]>();
	expectTypeOf(Rec.pick("name")(user)).toEqualTypeOf<Pick<User, "name">>();
	expectTypeOf(Rec.omit("age")(user)).toEqualTypeOf<Omit<User, "age">>();
});

test("absent channels: empty traversal defaults to never", () => {
	expectTypeOf(Rec.sequence.Maybe({})).toEqualTypeOf<Maybe<{}>>();
	expectTypeOf(Rec.sequence.Result({})).toEqualTypeOf<Result<never, {}>>();
	expectTypeOf(Rec.compact({})).toEqualTypeOf<Readonly<Record<string, never>>>();
});

test("merge: accepts a wider base record without erasing its fields", () => {
	const base = { retries: 1, timeout: 100 };
	const merged = pipe(base, Rec.merge({ retries: 3 }));

	expectTypeOf(merged.retries).toEqualTypeOf<3>();
	expectTypeOf(merged.timeout).toEqualTypeOf<number>();
});

test("interface records: lookup, filter, map, mapKeys, compact, mergeWith and size accept them", () => {
	interface User {
		readonly name: string;
		readonly age: number;
	}
	const user: User = { name: "a", age: 1 };

	expectTypeOf(Rec.lookup("name")(user)).toEqualTypeOf<Maybe<string>>();
	expectTypeOf(Rec.filter((value: string | number) => String(value).length > 0)(user)).toEqualTypeOf<
		Readonly<Record<string, string | number>>
	>();
	expectTypeOf(Rec.map((value: string | number) => String(value))(user)).toEqualTypeOf<
		Readonly<Record<"name" | "age", string>>
	>();
	expectTypeOf(Rec.mapKeys((key) => key.toUpperCase())(user)).toEqualTypeOf<Readonly<Record<string, string | number>>>();
	expectTypeOf(Rec.size(user)).toEqualTypeOf<number>();
	expectTypeOf(Rec.is.empty(user)).toEqualTypeOf<boolean>();
	expectTypeOf(Rec.mergeWith((a: string, b: string) => a + b)({ name: "a" } as const)({ name: "b" } as const))
		.toEqualTypeOf<Readonly<Record<string, string>>>();
});

test("compact and sequence: interface records of Maybe/Result preserve value extraction", () => {
	interface Fields {
		readonly user: Maybe<{ readonly name: string; }>;
		readonly count: Maybe<number>;
	}
	const fields: Fields = { user: Maybe.make.some({ name: "a" }), count: Maybe.make.none() };

	expectTypeOf(Rec.compact(fields)).toEqualTypeOf<Readonly<Record<string, { readonly name: string; } | number>>>();
	expectTypeOf(Rec.sequence.Maybe(fields)).toEqualTypeOf<
		Maybe<{ readonly user: { readonly name: string; }; readonly count: number; }>
	>();
});

test("compact and sequence: accept optional wrapper fields", () => {
	interface OptionalMaybeFields {
		readonly name: Maybe<string>;
		readonly email?: Maybe<string>;
	}
	const maybeFields: OptionalMaybeFields = { name: Maybe.make.some("Alice") };

	expectTypeOf(Rec.compact(maybeFields)).toEqualTypeOf<Readonly<Record<string, string>>>();
	expectTypeOf(Rec.sequence.Maybe(maybeFields)).toEqualTypeOf<
		Maybe<{ readonly name: string; readonly email?: string | undefined; }>
	>();

	interface OptionalResultFields {
		readonly name: Result<string, string>;
		readonly email?: Result<boolean, string>;
	}
	const resultFields: OptionalResultFields = { name: Result.make.ok("Alice") };

	expectTypeOf(Rec.sequence.Result(resultFields)).toEqualTypeOf<
		Result<string | boolean, { readonly name: string; readonly email?: string | undefined; }>
	>();
});

test("compact and sequence: reject unwrapped fields and arrays", () => {
	expectTypeOf(Rec.compact({ name: Maybe.make.some("Alice") })).toEqualTypeOf<Readonly<Record<string, string>>>();

	// @ts-expect-error mixed record includes a raw string field
	Rec.compact({ name: Maybe.make.some("Alice"), email: "a@b.c" });
	// @ts-expect-error mixed record includes a raw string field
	Rec.sequence.Maybe({ name: Maybe.make.some("Alice"), email: "a@b.c" });
	// @ts-expect-error mixed record includes a raw string field
	Rec.sequence.Result({ name: Result.make.ok("Alice"), email: "a@b.c" });
	// @ts-expect-error arrays are not records
	Rec.compact([Maybe.make.some("Alice")]);
	// @ts-expect-error arrays are not records
	Rec.sequence.Maybe([Maybe.make.some("Alice")]);
	// @ts-expect-error arrays are not records
	Rec.sequence.Result([Result.make.ok("Alice")]);
});

test("compact and sequence: union records preserve every branch's fields", () => {
	type ResultFields = { readonly email: Result<"bad-email", string>; } | { readonly age: Result<"bad-age", number>; };
	const fields: ResultFields = constTruthyBool() ? { email: Result.make.ok("a") } : { age: Result.make.ok(1) };
	const sequenced = Rec.sequence.Result(fields);

	expectTypeOf(sequenced).toEqualTypeOf<
		Result<"bad-email" | "bad-age", { readonly email: string; } | { readonly age: number; }>
	>();

	type MaybeFields = { readonly email: Maybe<string>; } | { readonly age: Maybe<number>; };
	const maybeFields: MaybeFields = constTruthyBool() ? { email: Maybe.make.some("a") } : { age: Maybe.make.some(1) };
	const compacted = Rec.compact(maybeFields);

	expectTypeOf(compacted).toEqualTypeOf<Readonly<Record<string, string | number>>>();
});

test("sequence and compact: union records with shared and branch-specific keys keep shared fields", () => {
	type ResultFields = { readonly shared: Result<"bad", string>; readonly email: Result<"bad-email", string>; } | {
		readonly shared: Result<"bad", string>;
		readonly age: Result<"bad-age", number>;
	};
	const fields: ResultFields = constTruthyBool()
		? { shared: Result.make.ok("s"), email: Result.make.ok("e") }
		: { shared: Result.make.ok("s"), age: Result.make.ok(1) };
	const sequenced = Rec.sequence.Result(fields);

	expectTypeOf(sequenced).toEqualTypeOf<
		Result<
			"bad" | "bad-email" | "bad-age",
			{ readonly shared: string; readonly email: string; } | { readonly shared: string; readonly age: number; }
		>
	>();
});

test("sequence and compact: accept generic record wrappers and wrapped length fields", () => {
	const genericResult = <T extends Record<string, Result<string, number>>>(fields: T) => Rec.sequence.Result(fields);
	const genericMaybe = <T extends Record<string, Maybe<number>>>(fields: T) => Rec.sequence.Maybe(fields);
	const genericCompact = <T extends Record<string, Maybe<number>>>(fields: T) => Rec.compact(fields);

	const a: Result<string, number> = constTruthyBool() ? Result.make.ok(1) : Result.make.err("e");
	const b: Maybe<number> = constTruthyBool() ? Maybe.make.some(1) : Maybe.make.none();

	expectTypeOf(genericResult({ a })).toEqualTypeOf<Result<string, { readonly a: number; }>>();
	expectTypeOf(genericMaybe({ b })).toEqualTypeOf<Maybe<{ readonly b: number; }>>();
	expectTypeOf(genericCompact({ b })).toEqualTypeOf<Readonly<Record<string, number>>>();

	const withLength = Rec.sequence.Result({ length: Result.make.ok(1), name: Result.make.ok("x") });

	expectTypeOf(withLength).toEqualTypeOf<Result<never, { readonly length: number; readonly name: string; }>>();
});

test("sequence and compact: symbol keys are omitted from inputs and outputs", () => {
	const id: unique symbol = Symbol("id");
	const symbolOnly = Rec.sequence.Result({ [id]: Result.make.ok(42) });

	expectTypeOf(symbolOnly).toEqualTypeOf<Result<never, {}>>();

	const mixed = Rec.sequence.Result({ user: Result.make.ok("u"), 42: Result.make.ok(7), [id]: Result.make.ok(9) });

	expectTypeOf(mixed).toEqualTypeOf<Result<never, { readonly 42: number; readonly user: string; }>>();

	const maybeSymbol = Rec.sequence.Maybe({ [id]: Maybe.make.some(1) });

	expectTypeOf(maybeSymbol).toEqualTypeOf<Maybe<{}>>();

	const compactSymbol = Rec.compact({ [id]: Maybe.make.some(1) });

	expectTypeOf(compactSymbol).toEqualTypeOf<Readonly<Record<string, never>>>();

	const rawSymbol = { [id]: "raw" };
	const ignored = Rec.sequence.Result(rawSymbol);

	expectTypeOf(ignored).toEqualTypeOf<Result<never, {}>>();
});

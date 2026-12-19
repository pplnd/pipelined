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
		expectTypeOf(Rec.NonEmpty.values(r)[0]).toEqualTypeOf<number>();
	}
});

test("map, filterMap, mapWithKey, mapKeys, mapEntries: transforms record structures", () => {
	const r = { a: 1, b: 2 };

	const mapped = pipe(r, Rec.map((n) => n.toString()));

	expectTypeOf(mapped).toEqualTypeOf<Readonly<Record<"a" | "b", string>>>();

	const filterMapped = pipe(r, Rec.filterMap((n) => (n > 1 ? Maybe.make.some(n.toString()) : Maybe.make.none())));

	expectTypeOf(filterMapped).toEqualTypeOf<Rec.Sparse<string>>();

	const mappedKey = pipe(r, Rec.mapWithKey((k, v) => `${k}:${v}`));

	expectTypeOf(mappedKey).toEqualTypeOf<Readonly<Record<"a" | "b", string>>>();

	const mappedKeys = pipe(r, Rec.mapKeys((k) => k.toUpperCase()));

	expectTypeOf(mappedKeys).toEqualTypeOf<Rec.Sparse<number>>();

	const mappedEnts = pipe(r, Rec.mapEntries((k, v) => [k.toUpperCase(), v * 10]));

	expectTypeOf(mappedEnts).toEqualTypeOf<Rec.Sparse<number>>();
});

test("filter & filterWithKey: filters records", () => {
	const r = { a: 1, b: 2 };

	const filtered = pipe(r, Rec.filter((n) => n > 1));

	expectTypeOf(filtered).toEqualTypeOf<Rec.Sparse<number>>();

	const filteredKey = pipe(r, Rec.filterWithKey((k, v) => k === "a" && v > 0));

	expectTypeOf(filteredKey).toEqualTypeOf<Rec.Sparse<number>>();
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

	expectTypeOf(merged.missing).toEqualTypeOf<number | undefined>();

	const mergedCustom = pipe(r1, Rec.mergeWith((a: number, b: number) => a + b)(r2));

	expectTypeOf(mergedCustom.missing).toEqualTypeOf<number | undefined>();
});

test("compact: removes None values from Maybe record", () => {
	const r: Readonly<Record<string, Maybe<number>>> = { a: Maybe.make.some(1), b: Maybe.make.none() };
	const compacted = Rec.compact(r);

	expectTypeOf(compacted).toEqualTypeOf<Rec.Sparse<number>>();
});

test("groupBy: creates grouped record of arrays", () => {
	const items = ["apple", "banana", "avocado"];
	const grouped = pipe(items, Rec.groupBy((s) => s[0]));

	expectTypeOf(grouped).toEqualTypeOf<Rec.Sparse<readonly string[]>>();
});

test("traverse & sequence: maps or transposes effects over records", () => {
	const r = { a: "1", b: "2" };

	const travMaybe = pipe(r, Rec.traverse.Maybe((s) => Maybe.make.some(Number(s))));

	expectTypeOf(travMaybe).toEqualTypeOf<Maybe<{ readonly a: number; readonly b: number; }>>();

	const travResult = pipe(
		r,
		Rec.traverse.Result((s) => constTruthyBool() ? Result.make.ok(Number(s)) : Result.make.err("parse_err")),
	);

	expectTypeOf(travResult).toEqualTypeOf<Result<"parse_err", { readonly a: number; readonly b: number; }>>();

	const seqMaybe = Rec.sequence.Maybe({ a: Maybe.make.some(1) });

	expectTypeOf(seqMaybe).toEqualTypeOf<Maybe<{ readonly a: number; }>>();

	const seqResult = Rec.sequence.Result({ a: constTruthyBool() ? Result.make.ok(1) : Result.make.err("err") });

	expectTypeOf(seqResult).toEqualTypeOf<Result<"err", { readonly a: number; }>>();
});

test("from.entries & to.Dict: converts between record and other structures", () => {
	const entries: readonly (readonly [string, number])[] = [["a", 1], ["b", 2]];
	const fromEntries = Rec.from.entries(entries);

	expectTypeOf(fromEntries).toEqualTypeOf<Rec.Sparse<number>>();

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

test("NonEmpty.map and mapWithKey: hoisted operations and zero-argument callbacks work directly and through pipe", () => {
	const singleton = Rec.NonEmpty.singleton("a", 1);
	const stringify = Rec.NonEmpty.map((value: number) => value.toString());

	expectTypeOf(stringify(singleton)).toEqualTypeOf<Rec.NonEmpty<string, "a">>();
	expectTypeOf(pipe(singleton, stringify)).toEqualTypeOf<Rec.NonEmpty<string, "a">>();

	const reset = Rec.NonEmpty.map(() => 0);

	expectTypeOf(reset(singleton)).toEqualTypeOf<Rec.NonEmpty<number, "a">>();
	expectTypeOf(pipe(singleton, reset)).toEqualTypeOf<Rec.NonEmpty<number, "a">>();

	const label = Rec.NonEmpty.mapWithKey((key: string, value: number) => `${key}:${value}`);

	expectTypeOf(label(singleton)).toEqualTypeOf<Rec.NonEmpty<string, "a">>();
	expectTypeOf(pipe(singleton, label)).toEqualTypeOf<Rec.NonEmpty<string, "a">>();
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
	expectTypeOf(Rec.compact({})).toEqualTypeOf<Rec.Sparse<never>>();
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
		Rec.Sparse<string | number>
	>();
	expectTypeOf(Rec.map((value: string | number) => String(value))(user)).toEqualTypeOf<
		Readonly<Record<"name" | "age", string>>
	>();
	expectTypeOf(Rec.mapKeys((key) => key.toUpperCase())(user)).toEqualTypeOf<Rec.Sparse<string | number>>();
	expectTypeOf(Rec.size(user)).toEqualTypeOf<number>();
	expectTypeOf(Rec.is.empty(user)).toEqualTypeOf<boolean>();
	expectTypeOf(Rec.mergeWith((a: string, b: string) => a + b)({ name: "a" } as const)({ name: "b" } as const))
		.toEqualTypeOf<{ readonly name: string; }>();
});

test("compact and sequence: interface records of Maybe/Result preserve value extraction", () => {
	interface Fields {
		readonly user: Maybe<{ readonly name: string; }>;
		readonly count: Maybe<number>;
	}
	const fields: Fields = { user: Maybe.make.some({ name: "a" }), count: Maybe.make.none() };

	expectTypeOf(Rec.compact(fields)).toEqualTypeOf<Rec.Sparse<{ readonly name: string; } | number>>();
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

	expectTypeOf(Rec.compact(maybeFields)).toEqualTypeOf<Rec.Sparse<string>>();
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
	expectTypeOf(Rec.compact({ name: Maybe.make.some("Alice") })).toEqualTypeOf<Rec.Sparse<string>>();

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

	expectTypeOf(compacted).toEqualTypeOf<Rec.Sparse<string | number>>();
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
	expectTypeOf(genericCompact({ b })).toEqualTypeOf<Rec.Sparse<number>>();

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

	expectTypeOf(compactSymbol).toEqualTypeOf<Rec.Sparse<never>>();

	const rawSymbol = { [id]: "raw" };
	const ignored = Rec.sequence.Result(rawSymbol);

	expectTypeOf(ignored).toEqualTypeOf<Result<never, {}>>();
});

test("enumeration: numeric keys become strings and branch-specific values survive", () => {
	const token = Symbol("internal");
	const prices = { default: "standard", 42: 15, [token]: true };

	expectTypeOf(Rec.keys(prices)).toEqualTypeOf<readonly ("default" | "42")[]>();
	expectTypeOf(Rec.values(prices)).toEqualTypeOf<readonly (string | number)[]>();
	expectTypeOf(Rec.entries(prices)).toEqualTypeOf<readonly (readonly ["default" | "42", string | number])[]>();
	expectTypeOf(Rec.lookup("42")(prices)).toEqualTypeOf<Maybe<number>>();
	expectTypeOf(Rec.values({ 42: 15 })).toEqualTypeOf<readonly number[]>();

	const profile = constTruthyBool() ? { kind: "person", phone: 42 } : { kind: "company", fax: "contact" };

	expectTypeOf(Rec.lookup("phone")(profile)).toEqualTypeOf<Maybe<number | undefined>>();

	const inspect = (item: { id: number; email: string; } | { id: number; active: boolean; }) => {
		expectTypeOf(Rec.values(item)).toEqualTypeOf<readonly (number | string | boolean)[]>();
		expectTypeOf(Rec.keys(item)).toEqualTypeOf<readonly ("id" | "email" | "active")[]>();
		expectTypeOf(Rec.lookup("active")(item)).toEqualTypeOf<Maybe<boolean>>();
	};
	inspect({ id: 1, email: "a" });
});

test("selection: dynamic keys guarantee only the selected fields", () => {
	const key = constTruthyBool() ? "home" : "office";
	const contact = { home: "private", office: "work" };

	expectTypeOf(Rec.pick(key)(contact)).toEqualTypeOf<{ home: string; } | { office: string; }>();

	const selected = Object.keys(contact).filter((field) => field === key);

	expectTypeOf(Rec.pick(...selected)(contact)).toEqualTypeOf<Partial<typeof contact>>();
	expectTypeOf(Rec.NonEmpty.singleton(key, 1)).toEqualTypeOf<
		Rec.NonEmpty<number, "home"> | Rec.NonEmpty<number, "office">
	>();

	const totals = Rec.mapEntries((label: string, amount: number) => [amount > 0 ? "debit" : "credit", amount])({
		cost: 1,
	});

	expectTypeOf(totals.credit).toEqualTypeOf<number | undefined>();
});

test("updateIn: callbacks receive a Maybe of the actual leaf", () => {
	const trim = Rec.updateIn(["contact", "name"], (name: Maybe<string>) => Maybe.getOrElse(() => "Guest")(name).trim());

	expectTypeOf(trim({ contact: { name: " Ada " } })).toEqualTypeOf<{ contact: { name: string; }; }>();
	expectTypeOf(trim({})).toBeObject();
	// @ts-expect-error Numeric names cannot be trimmed.
	expectTypeOf(trim({ contact: { name: 42 } })).toBeObject();
	// @ts-expect-error An absent path must be handled explicitly.
	expectTypeOf(Rec.updateIn(["contact"], (name: string) => name.trim())).toBeFunction();

	const update = (user: { contact?: { name: string; }; }) => trim(user);

	expectTypeOf(update({})).toBeObject();
});

test("updateIn: hoisted operations and zero-argument callbacks work through pipe", () => {
	const user = { contact: { name: " Ada " } };
	const trim = Rec.updateIn(["contact", "name"], (name: Maybe<string>) => Maybe.getOrElse(() => "Guest")(name).trim());

	expectTypeOf(trim({ contact: { name: " Ada " } })).toEqualTypeOf<{ contact: { name: string; }; }>();
	expectTypeOf(pipe(user, trim)).toEqualTypeOf<{ contact: { name: string; }; }>();

	const reset = Rec.updateIn(["contact", "name"], () => "anon");

	expectTypeOf(reset({ contact: { name: "Ada" } })).toEqualTypeOf<{ contact: { name: string; }; }>();
	expectTypeOf(pipe({ contact: { name: "Ada" } }, reset)).toEqualTypeOf<{ contact: { name: string; }; }>();
	expectTypeOf(pipe(user, Rec.updateIn(["contact", "name"], () => "anon"))).toEqualTypeOf<
		{ contact: { name: string; }; }
	>();

	// @ts-expect-error a hoisted operation rejects a record whose leaf does not match the callback
	trim({ contact: { name: 42 } });
});

test("pick: open records cannot guarantee requested fields", () => {
	const groups = pipe(["ok"], Rec.groupBy((status) => status));

	expectTypeOf(Rec.pick("failed")(groups).failed).toEqualTypeOf<readonly string[] | undefined>();

	const stats: Record<string, number> & { total: number; } = { total: 2 };
	const counts = Rec.pick("failed", "total")(stats);

	expectTypeOf(counts.total).toEqualTypeOf<number>();
	expectTypeOf(counts.failed).toEqualTypeOf<number | undefined>();

	const values = Rec.from.entries<number | undefined>([["explicit", undefined]]);

	expectTypeOf(Rec.lookup("explicit")(values)).toEqualTypeOf<Maybe<number | undefined>>();
	expectTypeOf(pipe(values, Rec.map((value) => value))).toEqualTypeOf<Rec.Sparse<number | undefined>>();
});

test("omit: numeric names are stringified and symbols are skipped", () => {
	const secret = Symbol("secret");

	expectTypeOf(Rec.omit("42")({ 42: 1, keep: true, [secret]: 1 })).toEqualTypeOf<{ keep: boolean; }>();
});

test("omit: runtime-chosen keys and dynamic key lists stay optional", () => {
	const profile = { id: 1, name: "Ada", email: "ada@example.com" };
	const choice = constTruthyBool() ? "email" : "name";

	const omitted = pipe(profile, Rec.omit(choice));

	expectTypeOf(omitted.id).toEqualTypeOf<number>();
	expectTypeOf(omitted.email).toEqualTypeOf<string | undefined>();
	expectTypeOf(omitted.name).toEqualTypeOf<string | undefined>();

	const dynamicKeys: string[] = ["email"];

	const dynamic = pipe(profile, Rec.omit(...dynamicKeys));

	expectTypeOf(dynamic.id).toEqualTypeOf<number | undefined>();
	expectTypeOf(dynamic.email).toEqualTypeOf<string | undefined>();
});

test("lookup: a literal key absent from a closed record is rejected while a dynamic string keeps the value union", () => {
	const profile = { id: 1, name: "Ada", email: "ada@example.com" };

	expectTypeOf(Rec.lookup("id")(profile)).toEqualTypeOf<Maybe<number>>();

	// @ts-expect-error — a typo of a declared key is rejected at the application site
	Rec.lookup("emial")(profile);

	// @ts-expect-error — the same mistyped key is rejected through pipe
	pipe(profile, Rec.lookup("emial"));

	const dynamicKey: string = constTruthyBool() ? "id" : "name";

	expectTypeOf(Rec.lookup(dynamicKey)(profile)).toEqualTypeOf<Maybe<number | string>>();
});

test("filter: grouped records visit only present entries", () => {
	const totals = pipe(
		[1, 2],
		Rec.groupBy((value) => String(value)),
		Rec.filter((group) => group.length > 0),
		Rec.mapWithKey((key, group) => key + group.length),
	);

	expectTypeOf(Rec.lookup("1")(totals)).toEqualTypeOf<Maybe<string>>();
	expectTypeOf(Rec.pick("42")({ 42: "priced" })["42"]).toEqualTypeOf<string>();
});

test("NonEmpty.singleton: a key chosen at runtime does not promise every field", () => {
	const single = Rec.NonEmpty.singleton(String("id"), 1);

	expectTypeOf(Rec.NonEmpty.values(single)[0]).toEqualTypeOf<number>();

	// @ts-expect-error — the key chosen at runtime may not exist
	single.missing.toFixed();
});

test("NonEmpty: open records keep their value type without spurious undefined", () => {
	const open: Readonly<Record<string, number>> = { a: 1 };
	const fromOpen = Rec.NonEmpty.from.record(open);

	if (fromOpen.kind === "Some") {
		expectTypeOf(Rec.NonEmpty.values(fromOpen.value)[0]).toEqualTypeOf<number>();
		expectTypeOf(Rec.NonEmpty.entries(fromOpen.value)[0]).toEqualTypeOf<readonly [string, number]>();
	}

	if (Rec.is.nonEmpty(open)) {
		expectTypeOf(Rec.NonEmpty.values(open)[0]).toEqualTypeOf<number>();
		expectTypeOf(Rec.NonEmpty.entries(open)[0]).toEqualTypeOf<readonly [string, number]>();
	}
});

test("NonEmpty: values and entries keep an explicit undefined in the payload type", () => {
	const maybeValue: number | undefined = constTruthyBool() ? undefined : 1;
	const explicit = Rec.NonEmpty.singleton("a", maybeValue);

	expectTypeOf(Rec.NonEmpty.values(explicit)[0]).toEqualTypeOf<number | undefined>();
	expectTypeOf(Rec.NonEmpty.entries(explicit)[0]).toEqualTypeOf<readonly ["a", number | undefined]>();

	const fromRecord = Rec.NonEmpty.from.record({ a: maybeValue });

	if (fromRecord.kind === "Some") {
		expectTypeOf(Rec.NonEmpty.values(fromRecord.value)[0]).toEqualTypeOf<number | undefined>();
	}

	const open: Readonly<Record<string, number | undefined>> = { a: undefined };

	if (Rec.is.nonEmpty(open)) {
		expectTypeOf(Rec.NonEmpty.values(open)[0]).toEqualTypeOf<number | undefined>();
	}
});

test("NonEmpty: a choice of keys keeps payload types", () => {
	const choiceKey = constTruthyBool() ? "name" : "visits";
	const single = Rec.NonEmpty.singleton(choiceKey, 1);

	expectTypeOf(Rec.NonEmpty.keys(single)[0]).toEqualTypeOf<"name" | "visits">();
	expectTypeOf(Rec.NonEmpty.values(single)[0]).toEqualTypeOf<number>();
	expectTypeOf(Rec.NonEmpty.entries(single)[0]).toEqualTypeOf<readonly ["name" | "visits", number]>();
});

test("sequence: dynamic dictionary keys stay optional", () => {
	const maybes: Record<string, Maybe<number>> = { x: Maybe.make.some(1) };
	const sequenced = Rec.sequence.Maybe(maybes);
	if (sequenced.kind === "Some") {
		// @ts-expect-error — an unproven dictionary key is not a number
		sequenced.value.missing.toFixed();
	}

	const results: Record<string, Result<string, number>> = { x: Result.make.ok(1) };
	const sequencedResults = Rec.sequence.Result(results);
	if (sequencedResults.kind === "Ok") {
		// @ts-expect-error — an unproven dictionary key is not a number
		sequencedResults.value.missing.toFixed();
	}

	if (sequenced.kind === "Some") {
		expectTypeOf(sequenced.value.x).toEqualTypeOf<number | undefined>();
	}
});

test("traverse: known keys survive a successful traversal", () => {
	const traversed = pipe({ a: 1, b: 2 }, Rec.traverse.Maybe((n) => Maybe.make.some(n * 2)));

	expectTypeOf(traversed).toEqualTypeOf<Maybe<{ readonly a: number; readonly b: number; }>>();
});

test("NonEmpty.map and mergeWith: guaranteed fields stay required", () => {
	const mapped = pipe(Rec.NonEmpty.singleton("one", 1), Rec.NonEmpty.map((n) => n * 2));

	expectTypeOf(mapped.one).toEqualTypeOf<number>();

	const merged = Rec.mergeWith((first: number, second: number) => first + second)({ b: 3 })({ a: 1, b: 2 });

	expectTypeOf(merged.a).toEqualTypeOf<number>();
});

test("merge: a dynamic overlay keeps base fields with a widened value", () => {
	const merged = Rec.merge(Rec.from.entries([["x", 1]]))({ title: "budget" });

	expectTypeOf(merged.title).toEqualTypeOf<string | number>();
});

test("omit and pick: unproven dictionary keys stay optional", () => {
	const source: Record<string, number> = { x: 1 };
	const omitted = Rec.omit("x")(source);
	// @ts-expect-error — an omitted dynamic key is not guaranteed
	omitted.x.toFixed();

	const prices: Record<number, string> = { 1: "A" };
	const picked = Rec.pick("2")(prices);
	// @ts-expect-error — a numeric dictionary pick is not guaranteed
	picked["2"].toUpperCase();

	expectTypeOf(Rec.size(omitted)).toEqualTypeOf<number>();
});

test("sparse output: an explicitly stored undefined survives a spread", () => {
	const counts: Record<string, number | undefined> = { ...Rec.from.entries([["x", 1]]), b: undefined };

	expectTypeOf(Rec.lookup("b")(counts)).toEqualTypeOf<Maybe<number | undefined>>();
	expectTypeOf(Rec.values(counts)).toEqualTypeOf<readonly (number | undefined)[]>();
});

test("sparse: a symbol read may be absent and a symbol-keyed record is assignable", () => {
	const meta = Symbol("meta");
	const sparse: Rec.Sparse<number> = { a: 1, [meta]: 2 };

	expectTypeOf(sparse.a).toEqualTypeOf<number | undefined>();
	expectTypeOf(sparse[meta]).toEqualTypeOf<unknown>();
});

test("sparse: a domain value with a present field is not mistaken for a present-entry carrier", () => {
	type Attendee = { readonly name: string; readonly present: boolean; };
	const attendee: Attendee = { name: "Ada", present: true };
	const roster: Rec.Sparse<Attendee> = { alice: attendee };

	expectTypeOf(Rec.values(roster)).toEqualTypeOf<readonly Attendee[]>();
	expectTypeOf(Rec.lookup("alice")(roster)).toEqualTypeOf<Maybe<Attendee>>();

	const mapped = Rec.map((value: Attendee) => value.name)(roster);

	expectTypeOf(mapped).toEqualTypeOf<Rec.Sparse<string>>();

	const plain = { alice: attendee };

	expectTypeOf(Rec.values(plain)).toEqualTypeOf<readonly Attendee[]>();
});

test("sparse: an arbitrary symbol property whose value is not A is assignable", () => {
	const meta = Symbol("meta");
	const tagged: Rec.Sparse<number> = { a: 1, [meta]: "meta" };

	expectTypeOf(tagged.a).toEqualTypeOf<number | undefined>();
});

test("updateIn: a pipeline types the changed path from the callback return and accepts an annotated optional leaf", () => {
	const nickname: string | undefined = constTruthyBool() ? "Ada" : undefined;
	const user = { id: 1, nickname };

	// An unannotated parameter is `Maybe<never>` (the record arrives after the operation is built),
	// so the changed path is typed from the callback's return value.
	const bumped = pipe(user, Rec.updateIn(["id"], (value) => (value.kind === "Some" ? value.value + 1 : 0)));

	expectTypeOf(bumped.id).toEqualTypeOf<number>();
	expectTypeOf(bumped.nickname).toEqualTypeOf<string | undefined>();

	const renamed = pipe(
		user,
		Rec.updateIn(["nickname"], (value: Maybe<string | undefined>) => Maybe.getOrElse(() => "anon")(value) ?? "anon"),
	);

	expectTypeOf(renamed.nickname).toEqualTypeOf<string>();

	const inferred = pipe(
		user,
		Rec.updateIn(["nickname"], (value) => (value.kind === "Some" ? value.value ?? "anon" : "anon")),
	);

	expectTypeOf(inferred.nickname).toEqualTypeOf<string>();

	// @ts-expect-error a leaf that can hold undefined requires an annotation that admits undefined
	pipe(user, Rec.updateIn(["nickname"], (value: Maybe<string>) => Maybe.getOrElse(() => "anon")(value)));
});

test("updateIn: preserves unaffected fields and rebuilds the changed path", () => {
	const bumped = pipe(
		{ stats: { visits: 1 }, title: "budget" },
		Rec.updateIn(["stats", "visits"], (visits: Maybe<number>) => (visits.kind === "Some" ? visits.value + 1 : 0)),
	);

	expectTypeOf(bumped).toEqualTypeOf<{ stats: { visits: number; }; title: string; }>();
});

test("updateIn: a generic wrapper preserves the input record's other fields", () => {
	function bumpAge<T extends { age: number; }>(record: T) {
		return pipe(record, Rec.updateIn(["age"], (age) => (age.kind === "Some" ? age.value + 1 : 0)));
	}

	const bumped = bumpAge({ age: 1, name: "Ada" });

	expectTypeOf(bumped).toEqualTypeOf<{ age: number; name: string; }>();
	expectTypeOf(bumped.name).toEqualTypeOf<string>();
});

test("NonEmpty: a literal-key record widens to the open non-empty type", () => {
	const single = Rec.NonEmpty.singleton("a", 1);
	const widened: Rec.NonEmpty<number> = single;

	expectTypeOf(widened).toEqualTypeOf<Rec.NonEmpty<number>>();

	const fromRecord = Rec.NonEmpty.from.record({ a: 1, b: 2 });
	if (fromRecord.kind === "Some") {
		const widenedFromRecord: Rec.NonEmpty<number> = fromRecord.value;

		expectTypeOf(widenedFromRecord).toEqualTypeOf<Rec.NonEmpty<number>>();
	}
});

test("NonEmpty.map: a choice of keys maps without losing the record", () => {
	const choiceKey = constTruthyBool() ? "name" : "visits";
	const mapped = pipe(Rec.NonEmpty.singleton(choiceKey, 1), Rec.NonEmpty.map((n) => n * 2));

	expectTypeOf(Rec.NonEmpty.values(mapped)[0]).toEqualTypeOf<number>();
});

test("updateIn: a parent missing from the input is created with the changed leaf", () => {
	const addVisit = Rec.updateIn(["stats", "visits"], (count: Maybe<number>) => Maybe.getOrElse(() => 0)(count) + 1);

	expectTypeOf(addVisit({}).stats.visits).toEqualTypeOf<number>();
});

test("NonEmpty.map and mapWithKey: reject a mapper that misses a union branch", () => {
	const record = constTruthyBool() ? Rec.NonEmpty.singleton("count", 1) : Rec.NonEmpty.singleton("status", "closed");

	// @ts-expect-error a number-only mapper cannot handle the string branch
	pipe(record, Rec.NonEmpty.map((n: number) => n.toFixed()));
	// @ts-expect-error a number-only mapper cannot handle the string branch
	pipe(record, Rec.NonEmpty.mapWithKey((_k, n: number) => n.toFixed()));

	const wider = pipe(record, Rec.NonEmpty.map((n: number | string) => String(n)));

	expectTypeOf(wider).toEqualTypeOf<Rec.NonEmpty<string, "count"> | Rec.NonEmpty<string, "status">>();

	const single = pipe(Rec.NonEmpty.singleton("count", 1), Rec.NonEmpty.map((n) => n.toFixed()));

	expectTypeOf(single).toEqualTypeOf<Rec.NonEmpty<string, "count">>();
});

test("updateIn: numeric keys are checked against the record's leaf type", () => {
	const updateYear = Rec.updateIn(["2026"], (value: Maybe<number>) => Maybe.getOrElse(() => 0)(value) + 1);

	expectTypeOf(updateYear({ 2026: 10 })).toEqualTypeOf<{ 2026: number; }>();
	expectTypeOf(updateYear({})).toEqualTypeOf<{ 2026: number; }>();

	// @ts-expect-error numeric key leaf is a string, not a number
	updateYear({ 2026: "closed" });
});

test("updateIn: optional parents and disjoint unions are checked at the leaf", () => {
	const trim = Rec.updateIn(["contact", "name"], (value: Maybe<string>) => Maybe.getOrElse(() => "Guest")(value).trim());
	type OptionalParent = { readonly contact?: { readonly name: string; }; };
	const optional: OptionalParent = {};
	const update = (record: OptionalParent) => trim(record);

	expectTypeOf(trim(optional)).toBeObject();
	expectTypeOf(update(optional)).toBeObject();

	// @ts-expect-error optional parent holds a number leaf
	trim({ contact: { name: 42 } });

	type Split = { readonly name: number; } | { readonly email: string; };
	const split: Split = constTruthyBool() ? { name: 2 } : { email: "x" };
	const nameOp = Rec.updateIn(["name"], (value: Maybe<string>) => Maybe.getOrElse(() => "Guest")(value).trim());

	// @ts-expect-error one union branch holds a number leaf
	nameOp(split);
});

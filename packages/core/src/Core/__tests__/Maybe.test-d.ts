import { constTruthyBool } from "#test-utils";
import { expectTypeOf, test } from "vitest";
import { pipe } from "../../Composition/pipe.ts";
import { Maybe } from "../Maybe.ts";
import { Result } from "../Result.ts";
import { Validation } from "../Validation.ts";

test("make: infers precise variant types for Some and None", () => {
	const someVal = Maybe.make.some(42);

	expectTypeOf(someVal).toEqualTypeOf<Maybe.Some<number>>();
	expectTypeOf(someVal.value).toEqualTypeOf<number>();

	const noneVal = Maybe.make.none();

	expectTypeOf(noneVal).toEqualTypeOf<Maybe.None>();
});

test("is guards: narrows Maybe to Some and None variant subtypes", () => {
	const naturalUnion: Maybe<number> = constTruthyBool() ? Maybe.make.some(42) : Maybe.make.none();

	if (Maybe.is.some(naturalUnion)) {
		expectTypeOf(naturalUnion).toEqualTypeOf<Maybe.Some<number>>();
		expectTypeOf(naturalUnion.value).toEqualTypeOf<number>();
	} else {
		expectTypeOf(naturalUnion).toEqualTypeOf<Maybe.None>();
	}

	if (Maybe.is.none(naturalUnion)) {
		expectTypeOf(naturalUnion).toEqualTypeOf<Maybe.None>();
	} else {
		expectTypeOf(naturalUnion).toEqualTypeOf<Maybe.Some<number>>();
	}
});

test("tryCatch: wraps fallible synchronous thunk into Maybe", () => {
	const result = Maybe.tryCatch(() => 42);

	expectTypeOf(result).toEqualTypeOf<Maybe<number>>();
});

test("map: preserves natural union and propagates value channel", () => {
	const naturalUnion: Maybe<number> = constTruthyBool() ? Maybe.make.some(42) : Maybe.make.none();

	const mapped = pipe(naturalUnion, Maybe.map((n) => n.toString()));

	expectTypeOf(mapped).toEqualTypeOf<Maybe<string>>();
});

test("chain: flattens nested optional contexts", () => {
	const naturalUnion: Maybe<number> = constTruthyBool() ? Maybe.make.some(42) : Maybe.make.none();

	const chained = pipe(naturalUnion, Maybe.chain((n) => (n > 0 ? Maybe.make.some(n.toString()) : Maybe.make.none())));

	expectTypeOf(chained).toEqualTypeOf<Maybe<string>>();
});

test("match: produces unified return type from exhaustive handlers", () => {
	const naturalUnion: Maybe<number> = constTruthyBool() ? Maybe.make.some(42) : Maybe.make.none();

	const outcome = pipe(naturalUnion, Maybe.match({ some: (val) => val > 0, none: () => false }));

	expectTypeOf(outcome).toEqualTypeOf<boolean>();
});

test("match: unifies array results as a mutable array", () => {
	const tag = String("staff");
	const naturalUnion = constTruthyBool() ? Maybe.make.some(tag) : Maybe.make.none();

	const tags = pipe(naturalUnion, Maybe.match({ some: (value) => [value], none: () => [] }));
	tags.push("admin");
	const sendToApi = (_items: string[]): void => {};
	sendToApi(tags);

	expectTypeOf(tags).toEqualTypeOf<string[]>();
});

test("getOrElse: widens return type to union with fallback", () => {
	const naturalUnion: Maybe<string> = constTruthyBool() ? Maybe.make.some("hello") : Maybe.make.none();

	const valSameType = pipe(naturalUnion, Maybe.getOrElse(() => "fallback"));

	expectTypeOf(valSameType).toEqualTypeOf<string>();

	const valWider = pipe(naturalUnion, Maybe.getOrElse((): null => null));

	expectTypeOf(valWider).toEqualTypeOf<string | null>();
});

test("tap & tapNone: executes side effects without modifying inner value", () => {
	const naturalUnion: Maybe<number> = constTruthyBool() ? Maybe.make.some(42) : Maybe.make.none();

	const tapped = pipe(naturalUnion, Maybe.tap((_n) => {}));

	expectTypeOf(tapped).toEqualTypeOf<Maybe<number>>();

	const tappedNone = pipe(naturalUnion, Maybe.tapNone(() => {}));

	expectTypeOf(tappedNone).toEqualTypeOf<Maybe<number>>();
});

test("from.Predicate & filter: narrows type with type guard refinement", () => {
	const isString = (val: unknown): val is string => typeof val === "string";
	const lifted = Maybe.from.Predicate(isString);

	expectTypeOf(lifted("hello")).toEqualTypeOf<Maybe<string>>();

	const naturalUnion: Maybe<unknown> = constTruthyBool() ? Maybe.make.some("hello") : Maybe.make.none();
	const filtered = pipe(naturalUnion, Maybe.filter(isString));

	expectTypeOf(filtered).toEqualTypeOf<Maybe<string>>();
});

test("from converters: converts nullable, Result, and Validation to Maybe", () => {
	// from.nullable
	const nullableVal: string | null = "abc";
	const resNullable = Maybe.from.nullable(nullableVal);

	expectTypeOf(resNullable).toEqualTypeOf<Maybe<string>>();

	const undefVal: string | undefined = "abc";
	const resUndef = Maybe.from.nullable(undefVal);

	expectTypeOf(resUndef).toEqualTypeOf<Maybe<string>>();

	const nullVal = null;
	const resNull = Maybe.from.nullable(nullVal);

	expectTypeOf(resNull).toEqualTypeOf<Maybe<never>>();

	// from.Result
	const okVal: Result<string, number> = constTruthyBool() ? Result.make.ok(42) : Result.make.err("err");
	const resFromResult = Maybe.from.Result(okVal);

	expectTypeOf(resFromResult).toEqualTypeOf<Maybe<number>>();

	// from.Validation
	const validationVal: Validation<string, number> = constTruthyBool()
		? Validation.make.passed(42)
		: Validation.make.failed("err");
	const resFromValidation = Maybe.from.Validation(validationVal);

	expectTypeOf(resFromValidation).toEqualTypeOf<Maybe<number>>();
});

test("to converters & sequence: converts Maybe to primitives/Result/Validation and swaps contexts", () => {
	const value = Number("42");
	const naturalUnion = constTruthyBool() ? Maybe.make.some(value) : Maybe.make.none();

	const toNullable = Maybe.to.nullable(naturalUnion);

	expectTypeOf(toNullable).toEqualTypeOf<number | null>();

	const toUndef = Maybe.to.undefined(naturalUnion);

	expectTypeOf(toUndef).toEqualTypeOf<number | undefined>();

	const toResult = pipe(naturalUnion, Maybe.to.Result(() => "missing"));

	expectTypeOf(toResult).toEqualTypeOf<Result<"missing", number>>();

	const toValidation = pipe(naturalUnion, Maybe.to.Validation(() => "missing"));

	expectTypeOf(toValidation).toEqualTypeOf<Validation<"missing", number>>();

	// sequence.Result
	const maybeResult: Maybe<Result<string, number>> = constTruthyBool()
		? Maybe.make.some(Result.make.ok(42))
		: Maybe.make.none();
	const sequenced = Maybe.sequence.Result(maybeResult);

	expectTypeOf(sequenced).toEqualTypeOf<Result<string, Maybe<number>>>();
});

test("apply: evaluates applicative computation inside Maybe", () => {
	const fnMaybe: Maybe<(n: number) => string> = constTruthyBool()
		? Maybe.make.some((n: number) => String(n))
		: Maybe.make.none();
	const argMaybe: Maybe<number> = constTruthyBool() ? Maybe.make.some(42) : Maybe.make.none();

	const applied = pipe(fnMaybe, Maybe.apply(argMaybe));

	expectTypeOf(applied).toEqualTypeOf<Maybe<string>>();
});

test("recover: provides fallback Maybe on None", () => {
	const naturalUnion: Maybe<number> = constTruthyBool() ? Maybe.make.some(42) : Maybe.make.none();

	const recoveredSame = pipe(naturalUnion, Maybe.recover(() => Maybe.make.some(0)));

	expectTypeOf(recoveredSame).toEqualTypeOf<Maybe<number>>();

	const recoveredWider = pipe(naturalUnion, Maybe.recover(() => Maybe.make.some("fallback")));

	expectTypeOf(recoveredWider).toEqualTypeOf<Maybe<number | string>>();
});

test("struct: combines homogeneous and heterogeneous Maybes into single object record", () => {
	const optA = constTruthyBool() ? Maybe.make.some(1) : Maybe.make.none();
	const optB = constTruthyBool() ? Maybe.make.some("foo") : Maybe.make.none();

	const structured = Maybe.struct({ a: optA, b: optB });

	expectTypeOf(structured).toEqualTypeOf<Maybe<{ a: number; b: string; }>>();
});

test("struct: extracts values from Some variants with a never fallback", () => {
	const noneOnly = Maybe.struct({ value: Maybe.make.none() });

	expectTypeOf(noneOnly).toEqualTypeOf<Maybe<{ value: never; }>>();

	const empty = Maybe.struct({});

	expectTypeOf(empty).toEqualTypeOf<Maybe<{}>>();
});

test("assign & assignTo: accumulates pipeline object record correctly", () => {
	const optA = constTruthyBool() ? Maybe.make.some(1) : Maybe.make.none();

	const bound = pipe(
		optA,
		Maybe.assignTo("a"),
		Maybe.assign("b", ({ a }) => (a > 0 ? Maybe.make.some(a.toString()) : Maybe.make.none())),
	);

	expectTypeOf(bound).toEqualTypeOf<Maybe<{ a: number; } & { b: string; }>>();
	expectTypeOf(bound).toMatchTypeOf<Maybe<{ a: number; b: string; }>>();
});

test("assign: appends new keys only — existing keys and primitive accumulators are rejected", () => {
	const bound = pipe(Maybe.make.some(1), Maybe.assignTo("a"), Maybe.assign("b", ({ a }) => Maybe.make.some(a + 1)));

	expectTypeOf(bound).toEqualTypeOf<Maybe<{ a: number; } & { b: number; }>>();

	// @ts-expect-error — "a" already exists on the accumulator; use map to update a field
	const updated = pipe(Maybe.make.some({ a: 1 }), Maybe.assign("a", () => Maybe.make.some(2)));

	expectTypeOf(updated).toBeObject();

	// @ts-expect-error — the accumulator must be an object, not a primitive
	expectTypeOf(Maybe.assign("label", (n: number) => Maybe.make.some(n))).toBeFunction();
});

test("assign: rejects keys present on any union branch", () => {
	type Account = { kind: "guest"; guestId: string; } | { kind: "member"; userId: string; };
	const guest = (): Account => ({ kind: "guest", guestId: "g1" });
	const member = (): Account => ({ kind: "member", userId: "u1" });
	const account: Maybe<Account> = constTruthyBool() ? Maybe.make.some(member()) : Maybe.make.some(guest());

	// @ts-expect-error — `userId` already exists on the member branch
	const overwritten = pipe(account, Maybe.assign("userId", () => Maybe.make.some(123)));

	expectTypeOf(overwritten).toBeObject();
});

test("negative: flags missing match handlers, invalid transforms, and variant incompatibilities", () => {
	const naturalUnion: Maybe<number> = constTruthyBool() ? Maybe.make.some(42) : Maybe.make.none();

	// @ts-expect-error Missing 'none' handler in match cases
	expectTypeOf(Maybe.match({ some: (n: number) => n })).toBeFunction();

	// @ts-expect-error Missing 'some' handler in match cases
	expectTypeOf(Maybe.match({ none: () => false })).toBeFunction();

	// @ts-expect-error Map transform must be a function
	expectTypeOf(Maybe.map(123)(naturalUnion)).toBeObject();

	// @ts-expect-error Chain transform must return a Maybe
	expectTypeOf(Maybe.chain((n: number) => n * 2)(naturalUnion)).toBeObject();

	// @ts-expect-error Maybe.make.some requires an argument
	expectTypeOf(Maybe.make.some()).toBeObject();

	// @ts-expect-error Struct field values must be Maybe instances
	expectTypeOf(Maybe.struct({ a: 123 })).toBeObject();

	// @ts-expect-error Maybe.None does not expose a 'value' property
	expectTypeOf(Maybe.make.none().value).toBeUndefined();

	// @ts-expect-error Some cannot be assigned to None
	const _someAsNone: Maybe.None = Maybe.make.some(42);

	// @ts-expect-error None cannot be assigned to Some
	const _noneAsSome: Maybe.Some<number> = Maybe.make.none();
});

test("getOrElse: none infers the fallback channel without unknown", () => {
	const value = pipe(Maybe.make.none(), Maybe.getOrElse(() => 0));

	expectTypeOf(value).toEqualTypeOf<number>();
});

test("converters: absent single-variant channels stay never", () => {
	const none = Maybe.make.none();

	expectTypeOf(Maybe.from.nullable(null)).toEqualTypeOf<Maybe<never>>();
	expectTypeOf(Maybe.to.nullable(none)).toEqualTypeOf<null>();
	expectTypeOf(pipe(none, Maybe.to.Result(() => "missing"))).toEqualTypeOf<Result<"missing", never>>();
});

test("recover: infallible fallback preserves the value channel", () => {
	const recovered = pipe(Maybe.make.none(), Maybe.recover(() => Maybe.make.none()));

	expectTypeOf(recovered).toEqualTypeOf<Maybe<never>>();
});

test("apply: a None argument keeps the wrapped function assignable in direct curried calls", () => {
	const double = (n: number) => n * 2;

	expectTypeOf(Maybe.apply(Maybe.make.none())(Maybe.make.some(double))).toEqualTypeOf<Maybe<number>>();
});

test("struct: accepts interface-typed records of containers", () => {
	interface Form {
		name: Maybe<string>;
		age: Maybe<number>;
	}
	const form: Form = { name: Maybe.make.some("a"), age: Maybe.make.some(1) };

	expectTypeOf(Maybe.struct(form)).toEqualTypeOf<Maybe<{ name: string; age: number; }>>();
});

test("matchValue: keeps handler payload channels typed", () => {
	type User = { name: string; };
	const user = { name: "Alice" };
	const naturalUnion = constTruthyBool() ? Maybe.make.some(user) : Maybe.make.none();

	const out = Maybe.matchValue(naturalUnion, {
		some: (value) => {
			expectTypeOf(value).toEqualTypeOf<User>();

			return value.name;
		},
		none: () => "guest",
	});

	expectTypeOf(out).toEqualTypeOf<string>();
});

test("matchValue: collapses same-type handler returns", () => {
	const naturalUnion = constTruthyBool() ? Maybe.make.some("alice") : Maybe.make.none();

	const upper = Maybe.matchValue(naturalUnion, { some: (value) => value.toUpperCase(), none: () => "guest" });

	expectTypeOf(upper).toEqualTypeOf<string>();
});

test("match: pipe form unifies disjoint handler returns when one return is annotated", () => {
	type User = { name: string; };
	const user = { name: "Alice" };
	const naturalUnion = constTruthyBool() ? Maybe.make.some(user) : Maybe.make.none();

	const out = pipe(naturalUnion, Maybe.match({ some: (value): User | null => value, none: () => null }));

	expectTypeOf(out).toEqualTypeOf<User | null>();
});

test("matchValue: widens unrelated handler returns to their union", () => {
	type User = { name: string; };
	const user = { name: "Alice" };
	const naturalUnion = constTruthyBool() ? Maybe.make.some(user) : Maybe.make.none();

	const out = Maybe.matchValue(naturalUnion, { some: (value) => value, none: () => null });

	expectTypeOf(out).toEqualTypeOf<User | null>();
});

test("matchValue: unifies array results as a mutable array", () => {
	const tag = String("staff");
	const naturalUnion = constTruthyBool() ? Maybe.make.some(tag) : Maybe.make.none();

	const tags = Maybe.matchValue(naturalUnion, { some: (value) => [value], none: () => [] });
	tags.push("admin");
	const sendToApi = (_items: string[]): void => {};
	sendToApi(tags);

	expectTypeOf(tags).toEqualTypeOf<string[]>();
});

test("matchValue: widens nested handler arrays while preserving discriminants", () => {
	const user = { name: "Alice" };
	const naturalUnion = constTruthyBool() ? Maybe.make.some(user) : Maybe.make.none();

	const view = Maybe.matchValue(naturalUnion, {
		some: (value) => ({ kind: "present", tags: [value.name], meta: { state: "ready" } }),
		none: () => ({ kind: "absent" }),
	});

	expectTypeOf(view).toEqualTypeOf<
		{ readonly kind: "present"; readonly tags: [string]; readonly meta: { readonly state: "ready"; }; } | {
			readonly kind: "absent";
		}
	>();

	if (view.kind === "present") {
		view.tags.push("admin");

		expectTypeOf(view.meta.state).toEqualTypeOf<"ready">();
	}
});

test("match: curried pipe form infers the value channel from the piped data", () => {
	const naturalUnion = constTruthyBool() ? Maybe.make.some(42) : Maybe.make.none();

	const rendered = pipe(naturalUnion, Maybe.match({ some: (value) => `id: ${value}`, none: () => "no id" }));

	expectTypeOf(rendered).toEqualTypeOf<string>();
});

test("negative: matchValue cases must be exhaustive", () => {
	const naturalUnion = constTruthyBool() ? Maybe.make.some(42) : Maybe.make.none();

	// @ts-expect-error Missing 'none' handler in matchValue cases
	expectTypeOf(Maybe.matchValue(naturalUnion, { some: (value) => value })).toBeNumber();
});

test("struct: marks required fields that can be undefined as optional in the output", () => {
	const avatar: Maybe<string> | undefined = constTruthyBool() ? Maybe.make.some("url") : undefined;
	const structured = Maybe.struct({ avatar, name: Maybe.make.some("Alice") });

	expectTypeOf(structured).toEqualTypeOf<Maybe<{ avatar?: string | undefined; name: string; }>>();
});

test("struct: accepts generic record wrappers, wrapped length fields, and rejects arrays", () => {
	const generic = <T extends Record<string, Maybe<number>>>(fields: T) => Maybe.struct(fields);
	const a: Maybe<number> = constTruthyBool() ? Maybe.make.some(1) : Maybe.make.none();
	const b: Maybe<number> = constTruthyBool() ? Maybe.make.some(2) : Maybe.make.none();
	const wrapped = generic({ a, b });

	expectTypeOf(wrapped).toEqualTypeOf<Maybe<{ a: number; b: number; }>>();

	const withLength = Maybe.struct({ length: Maybe.make.some(1), name: Maybe.make.some("x") });

	expectTypeOf(withLength).toEqualTypeOf<Maybe<{ length: number; name: string; }>>();

	// @ts-expect-error arrays are not records of maybes
	Maybe.struct([Maybe.make.some(1)]);
	// @ts-expect-error unwrapped fields are rejected
	Maybe.struct({ a: "raw" });
});

test("struct: validates numeric keys and disjoint union branches", () => {
	const numeric = Maybe.struct({ name: Maybe.make.some("Alice"), 42: Maybe.make.some(7) });

	expectTypeOf(numeric).toEqualTypeOf<Maybe<{ name: string; 42: number; }>>();

	type Disjoint = { readonly email: Maybe<string>; } | { readonly age: Maybe<number>; };
	const disjoint: Disjoint = constTruthyBool() ? { email: Maybe.make.some("a") } : { age: Maybe.make.some(42) };
	const disjointResult = Maybe.struct(disjoint);

	expectTypeOf(disjointResult).toEqualTypeOf<Maybe<{ readonly email: string; } | { readonly age: number; }>>();

	// @ts-expect-error numeric key must hold a Maybe
	Maybe.struct({ name: Maybe.make.some("Alice"), 42: "raw" });
	// @ts-expect-error a union branch that is not a Maybe record must be rejected
	Maybe.struct(constTruthyBool() ? { email: Maybe.make.some("a") } : { age: 42 } as const);
});

test("assignTo: one runtime choice produces one field", () => {
	type Field = { home: number; } | { office: number; };
	const select = (key: "home" | "office") => pipe(Maybe.make.some(1), Maybe.assignTo(key));

	expectTypeOf(select("office")).toEqualTypeOf<Maybe<Field>>();
});

test("chain: absent branches cannot contribute a value", () => {
	expectTypeOf(pipe(Maybe.make.some(1), Maybe.chain(() => Maybe.make.none()))).toEqualTypeOf<Maybe<never>>();
	expectTypeOf(Maybe.from.Result(Result.make.err("offline"))).toEqualTypeOf<Maybe<never>>();
	expectTypeOf(Maybe.from.Validation(Validation.make.failed("invalid"))).toEqualTypeOf<Maybe<never>>();
});

test("assignTo: a key chosen at runtime does not promise every field", () => {
	const assigned = Maybe.assignTo(String("id"))(Maybe.make.some(123));

	expectTypeOf(assigned).toEqualTypeOf<Maybe<Partial<Record<string, number>>>>();

	// @ts-expect-error — the key chosen at runtime may not exist
	Maybe.map((record) => record.missing.toFixed())(assigned);
});

test("assign: a key that can collide with the piped accumulator is rejected", () => {
	const base: Maybe<{ name: string; }> = Maybe.make.some({ name: "Joe" });
	const choiceKey = constTruthyBool() ? "name" : "visits";

	// @ts-expect-error — a key chosen at runtime may equal an existing field
	pipe(base, Maybe.assign(String("name"), () => Maybe.make.some(1)));
	// @ts-expect-error — one alternative of the choice already exists
	pipe(base, Maybe.assign(choiceKey, () => Maybe.make.some(1)));
	// @ts-expect-error — a stringified numeric key matches the numeric field
	pipe(Maybe.make.some({ 1: "one" }), Maybe.assign("1", () => Maybe.make.some(1)));

	const allowed = pipe(base, Maybe.assign("visits", () => Maybe.make.some(1)));

	expectTypeOf(allowed).toEqualTypeOf<Maybe<{ name: string; } & { visits: number; }>>();
});

test("match: mixed sync and async handlers widen to the union of their returns", () => {
	const maybe: Maybe<number> = constTruthyBool() ? Maybe.make.some(1) : Maybe.make.none();
	const mixed = pipe(
		maybe,
		Maybe.match({ some: async (value: number) => await Promise.resolve(value * 2), none: () => 0 }),
	);

	expectTypeOf(mixed).toEqualTypeOf<Promise<number> | number>();
});

test("match: a choice between a Some-only and a None-only input reaches the handler", () => {
	const choice: Maybe<number> | Maybe<never> = constTruthyBool() ? Maybe.make.some(1) : Maybe.make.none();
	const matched = pipe(choice, Maybe.match({ some: (value) => value + 1, none: () => 0 }));

	expectTypeOf(matched).toEqualTypeOf<number>();
});

test("chain: a callback choosing between unrelated payloads keeps both", () => {
	const flag = constTruthyBool();
	const payload = pipe(
		Maybe.make.some(1),
		Maybe.chain(() => (flag ? Maybe.make.some({ path: "/a" }) : Maybe.make.some({ href: "/b" }))),
	);

	expectTypeOf(payload).toEqualTypeOf<Maybe<{ path: string; } | { href: string; }>>();
});

test("struct: dynamic dictionary keys stay optional", () => {
	const fields: Record<string, Maybe<number>> = { x: Maybe.make.some(1) };
	const struct = Maybe.struct(fields);

	if (struct.kind === "Some") {
		expectTypeOf(struct.value.x).toEqualTypeOf<number | undefined>();

		// @ts-expect-error — an unproven dictionary key is not a number
		struct.value.missing.toFixed();
	}
});

test("map & chain: a choice between variant-only Maybes reaches the present branch", () => {
	const choice: Maybe<number> | Maybe<never> = constTruthyBool() ? Maybe.make.some(1) : Maybe.make.none();
	const mapped = pipe(choice, Maybe.map((value) => value + 1));

	expectTypeOf(mapped).toEqualTypeOf<Maybe<number>>();

	const chained = pipe(choice, Maybe.chain((value) => Maybe.make.some(value + 1)));

	expectTypeOf(chained).toEqualTypeOf<Maybe<number>>();

	const mapMixed = (input: Maybe<number> | Maybe<string>) => pipe(input, Maybe.map((value) => value));
	const mappedMixed = mapMixed(constTruthyBool() ? Maybe.make.some(1) : Maybe.make.none());

	expectTypeOf(mappedMixed).toEqualTypeOf<Maybe<number | string>>();
});

test("map & chain: a single-branch input infers the callback input from the piped Maybe", () => {
	const maybe: Maybe<number> = constTruthyBool() ? Maybe.make.some(1) : Maybe.make.none();
	const mapped = pipe(maybe, Maybe.map((value) => value.toString()));

	expectTypeOf(mapped).toEqualTypeOf<Maybe<string>>();

	const chained = pipe(maybe, Maybe.chain((value) => Maybe.make.some(value.toString())));

	expectTypeOf(chained).toEqualTypeOf<Maybe<string>>();
});

test("map & chain: a standalone annotated mapper keeps its precise input", () => {
	const double = Maybe.map((value: number) => value + 1);
	const mapped = double(Maybe.make.some(1));

	expectTypeOf(mapped).toEqualTypeOf<Maybe<number>>();

	// @ts-expect-error — the mapper rejects an unrelated payload
	double(Maybe.make.some("x"));

	const next = Maybe.chain((value: number) => Maybe.make.some(value + 1));
	const chained = next(Maybe.make.some(1));

	expectTypeOf(chained).toEqualTypeOf<Maybe<number>>();

	// @ts-expect-error — the mapper rejects an unrelated payload
	next(Maybe.make.some("x"));
});

test("map & chain: explicit type arguments still resolve", () => {
	const mapped = Maybe.map<number, string>((value) => value.toString())(Maybe.make.some(1));

	expectTypeOf(mapped).toEqualTypeOf<Maybe<string>>();

	const chained = Maybe.chain<number, Maybe<string>>((value) => Maybe.make.some(value.toString()))(Maybe.make.some(1));

	expectTypeOf(chained).toEqualTypeOf<Maybe<string>>();
});

test("map & chain: reject a contradicting callback annotation in a pipeline", () => {
	const maybe: Maybe<number> = constTruthyBool() ? Maybe.make.some(42) : Maybe.make.none();

	// @ts-expect-error — the callback must accept the piped value channel
	pipe(maybe, Maybe.map((value: string) => value.toUpperCase()));
	// @ts-expect-error — a freshly constructed Some still carries the value channel
	pipe(Maybe.make.some(5), Maybe.map((value: string) => value.toUpperCase()));
	// @ts-expect-error — the chain callback must accept the piped value channel
	pipe(maybe, Maybe.chain((value: string) => Maybe.make.some(value.toUpperCase())));

	expectTypeOf(Maybe.map((value: number) => value + 1)(Maybe.make.some(1))).toEqualTypeOf<Maybe<number>>();
});

test("matchValue & match: preserve handler object-literal discriminants", () => {
	const maybe: Maybe<number> = constTruthyBool() ? Maybe.make.some(1) : Maybe.make.none();

	const direct = Maybe.matchValue(maybe, {
		some: (value) => ({ kind: "ready", value }),
		none: () => ({ kind: "empty" }),
	});

	expectTypeOf(direct).toEqualTypeOf<
		{ readonly kind: "ready"; readonly value: number; } | { readonly kind: "empty"; }
	>();

	const piped = pipe(
		maybe,
		Maybe.match({ some: (value) => ({ kind: "ready", value }), none: () => ({ kind: "empty" }) }),
	);

	expectTypeOf(piped).toEqualTypeOf<{ readonly kind: "ready"; readonly value: number; } | { readonly kind: "empty"; }>();
});

test("matchValue: ignores metadata fields on a pre-declared handler bundle", () => {
	const maybe: Maybe<number> = constTruthyBool() ? Maybe.make.some(1) : Maybe.make.none();
	const handlers = { some: (value: number) => value * 2, none: () => 0, label: "maybe" };

	const out = Maybe.matchValue(maybe, handlers);

	expectTypeOf(out).toEqualTypeOf<number>();
});

test("matchValue: a single-variant input types the absent handler channel as never", () => {
	const out = Maybe.matchValue(Maybe.make.none(), {
		some: (value) => {
			expectTypeOf(value).toBeNever();

			return "present";
		},
		none: () => "empty",
	});

	expectTypeOf(out).toEqualTypeOf<string>();
});

test("apply, tap and sequence default absent channels to never", () => {
	expectTypeOf(Maybe.sequence.Result(Maybe.make.none())).toEqualTypeOf<Result<never, Maybe<never>>>();
	expectTypeOf(Maybe.sequence.Result(Maybe.make.some(Result.make.ok(42)))).toEqualTypeOf<Result<never, Maybe<number>>>();
	expectTypeOf(Maybe.apply(Maybe.make.some(5))(Maybe.make.none())).toEqualTypeOf<Maybe<never>>();

	const tapped = pipe(
		Maybe.make.none(),
		Maybe.tap((value) => {
			expectTypeOf(value).toBeNever();
		}),
	);

	expectTypeOf(tapped).toEqualTypeOf<Maybe<never>>();
});

test("matchValue & match: return an existing nominal instance with its declared type", () => {
	class Account {
		private readonly secret: number;
		readonly name: string;
		constructor(name: string, secret: number) {
			this.name = name;
			this.secret = secret;
		}
	}

	const account = new Account("Ada", 1);
	const maybe: Maybe<number> = constTruthyBool() ? Maybe.make.some(1) : Maybe.make.none();

	const direct = Maybe.matchValue(maybe, { some: () => account, none: () => account });

	expectTypeOf(direct).toEqualTypeOf<Account>();

	const piped = pipe(maybe, Maybe.match({ some: () => account, none: () => account }));

	expectTypeOf(piped).toEqualTypeOf<Account>();

	const tagged = Maybe.matchValue(maybe, {
		some: (value) => ({ kind: "some" as const, value }),
		none: () => ({ kind: "none" as const }),
	});

	expectTypeOf(tagged).toEqualTypeOf<{ readonly kind: "some"; readonly value: number; } | { readonly kind: "none"; }>();

	const identity = <T>(value: T): T => value;
	const wrap = (value: number) => ({ value });
	const wrapped = Maybe.matchValue(maybe, { some: () => identity(account), none: () => wrap(1) });

	expectTypeOf(wrapped).toEqualTypeOf<Account | { value: number; }>();
});

test("match: annotated standalone cases infer channels and each return", () => {
	const maybe: Maybe<number> = constTruthyBool() ? Maybe.make.some(1) : Maybe.make.none();

	const tagged = Maybe.match({ none: () => ({ kind: "none" }), some: (value: number) => ({ kind: "some", value }) })(
		maybe,
	);

	expectTypeOf(tagged).toEqualTypeOf<{ readonly kind: "none"; } | { readonly kind: "some"; readonly value: number; }>();

	const label = Maybe.match({ none: () => "none", some: (value: number) => `id: ${value}` })(maybe);

	expectTypeOf(label).toEqualTypeOf<string>();

	const standalone = Maybe.match({ none: () => "none", some: () => "some" });

	expectTypeOf(standalone(maybe)).toEqualTypeOf<string>();

	const piped = pipe(maybe, Maybe.match({ none: () => "none", some: (value: number) => `id: ${value}` }));

	expectTypeOf(piped).toEqualTypeOf<string>();

	const explicit = Maybe.match<number, string>({ none: () => "none", some: (value) => `id: ${value}` });

	expectTypeOf(explicit).toEqualTypeOf<(maybe: Maybe<number>) => string>();
});

test("match: shared-return overload normalises the handler return", () => {
	const literal = Maybe.match<number, "none" | "some">({ none: () => "none", some: () => "some" });

	expectTypeOf(literal).toEqualTypeOf<(maybe: Maybe<number>) => string>();

	const tagged = Maybe.match<number, { kind: "none"; } | { kind: "some"; value: number; }>({
		none: () => ({ kind: "none" }),
		some: (value) => ({ kind: "some", value }),
	});

	expectTypeOf(tagged).toEqualTypeOf<(maybe: Maybe<number>) => { kind: "none"; } | { kind: "some"; value: number; }>();

	const explicit = Maybe.match<number, string>({ none: () => "none", some: (value) => `id: ${value}` });

	expectTypeOf(explicit).toEqualTypeOf<(maybe: Maybe<number>) => string>();
});

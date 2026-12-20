import { constTruthyBool } from "#test-utils";
import { expectTypeOf, test } from "vitest";
import { pipe } from "../../Composition/pipe.ts";
import { Maybe } from "../Maybe.ts";
import { Result } from "../Result.ts";
import { Validation } from "../Validation.ts";

test("make: infers precise variant types for Passed and Failed", () => {
	const passedVal = Validation.make.passed(42);

	expectTypeOf(passedVal).toEqualTypeOf<Validation.Passed<number>>();
	expectTypeOf(passedVal.value).toEqualTypeOf<number>();

	const failedVal = Validation.make.failed("failed");

	expectTypeOf(failedVal).toEqualTypeOf<Validation.Failed<"failed">>();
	expectTypeOf(failedVal.errors).toEqualTypeOf<readonly ["failed", ..."failed"[]]>();

	const failedAllVal = Validation.make.failedAll(["err1", "err2"]);

	expectTypeOf(failedAllVal).toEqualTypeOf<Validation.Failed<string>>();
	expectTypeOf(failedAllVal.errors).toEqualTypeOf<readonly [string, ...string[]]>();
});

test("is guards: narrows Validation to Passed and Failed variant subtypes", () => {
	const naturalUnion: Validation<string, number> = constTruthyBool()
		? Validation.make.passed(42)
		: Validation.make.failed("err");

	if (Validation.is.passed(naturalUnion)) {
		expectTypeOf(naturalUnion).toEqualTypeOf<Validation.Passed<number>>();
		expectTypeOf(naturalUnion.value).toEqualTypeOf<number>();
	} else {
		expectTypeOf(naturalUnion).toEqualTypeOf<Validation.Failed<string>>();
		expectTypeOf(naturalUnion.errors).toEqualTypeOf<readonly [string, ...string[]]>();
	}

	if (Validation.is.failed(naturalUnion)) {
		expectTypeOf(naturalUnion).toEqualTypeOf<Validation.Failed<string>>();
		expectTypeOf(naturalUnion.errors).toEqualTypeOf<readonly [string, ...string[]]>();
	} else {
		expectTypeOf(naturalUnion).toEqualTypeOf<Validation.Passed<number>>();
		expectTypeOf(naturalUnion.value).toEqualTypeOf<number>();
	}
});

test("tryCatch: wraps fallible synchronous thunk into Validation with typed error", () => {
	const result = Validation.tryCatch(() => 42, {
		onError: (err: unknown) => (err instanceof Error ? err.message : String(err)),
	});

	expectTypeOf(result).toEqualTypeOf<Validation<string, number>>();
});

test("map / mapError: preserves natural union and propagates channel types", () => {
	const naturalUnion: Validation<string, number> = constTruthyBool()
		? Validation.make.passed(42)
		: Validation.make.failed("err");

	const mapped = pipe(naturalUnion, Validation.map((n) => n.toString()));

	expectTypeOf(mapped).toEqualTypeOf<Validation<string, string>>();

	const mappedErr = pipe(naturalUnion, Validation.mapError((err) => err.length));

	expectTypeOf(mappedErr).toEqualTypeOf<Validation<number, number>>();
});

test("apply: accumulates error unions across applicative evaluations", () => {
	const valF: Validation<"ERR_A", (n: number) => string> = constTruthyBool()
		? Validation.make.passed((n: number) => n.toString())
		: Validation.make.failed("ERR_A");

	const valA: Validation<"ERR_B", number> = constTruthyBool()
		? Validation.make.passed(42)
		: Validation.make.failed("ERR_B");

	const applied = pipe(valF, Validation.apply(valA));

	expectTypeOf(applied).toEqualTypeOf<Validation<"ERR_A" | "ERR_B", string>>();
});

test("match: produces unified return type from exhaustive handlers", () => {
	const naturalUnion: Validation<string, number> = constTruthyBool()
		? Validation.make.passed(42)
		: Validation.make.failed("err");

	const outcome = pipe(
		naturalUnion,
		Validation.match({ passed: (val) => val > 0, failed: (errors) => errors.length > 0 }),
	);

	expectTypeOf(outcome).toEqualTypeOf<boolean>();
});

test("getOrElse: extracts value or widens return type with fallback thunk", () => {
	const naturalUnion: Validation<string, number> = constTruthyBool()
		? Validation.make.passed(42)
		: Validation.make.failed("err");

	const valSameType = pipe(naturalUnion, Validation.getOrElse(() => 0));

	expectTypeOf(valSameType).toEqualTypeOf<number>();

	const valWider = pipe(naturalUnion, Validation.getOrElse((): null => null));

	expectTypeOf(valWider).toEqualTypeOf<number | null>();
});

test("tap & tapError: preserve exact channel types through side effects", () => {
	const naturalUnion: Validation<"ERR", number> = constTruthyBool()
		? Validation.make.passed(42)
		: Validation.make.failed("ERR");

	const tapped = pipe(naturalUnion, Validation.tap((_n) => {}));

	expectTypeOf(tapped).toEqualTypeOf<Validation<"ERR", number>>();

	const tappedErr = pipe(naturalUnion, Validation.tapError((_errs) => {}));

	expectTypeOf(tappedErr).toEqualTypeOf<Validation<"ERR", number>>();
});

test("recover & recoverUnless: preserves or widens recovery error and value types", () => {
	const initial: Validation<"INIT_ERR", number> = constTruthyBool()
		? Validation.make.passed(42)
		: Validation.make.failed("INIT_ERR");

	// Fallible recovery
	const recovered = pipe(
		initial,
		Validation.recover((_errors) =>
			constTruthyBool() ? Validation.make.passed("fallback") : Validation.make.failed("RECOVER_ERR" as const)
		),
	);

	expectTypeOf(recovered).toEqualTypeOf<Validation<"RECOVER_ERR", number | string>>();

	// Infallible recovery (does not collapse E2 to unknown)
	const recoveredInfallible = pipe(initial, Validation.recover((_errors) => Validation.make.passed("fallback")));

	expectTypeOf(recoveredInfallible).toEqualTypeOf<Validation<never, number | string>>();

	// recoverUnless
	const recoveredUnless = pipe(
		initial,
		Validation.recoverUnless((e) => e === "INIT_ERR", () => Validation.make.passed("fallback")),
	);

	expectTypeOf(recoveredUnless).toEqualTypeOf<Validation<"INIT_ERR", number | string>>();
});

test("from converters: converts nullable, Predicate, Maybe, and Result to Validation", () => {
	// from.Predicate
	const isString = (val: unknown): val is string => typeof val === "string";
	const lifted = Validation.from.Predicate(isString, () => "not a string" as const);

	expectTypeOf(lifted("hello")).toEqualTypeOf<Validation<"not a string", string>>();

	// from.nullable
	const nullableVal: string | null = "abc";
	const resNullable = Validation.from.nullable(() => "is_null" as const)(nullableVal);

	expectTypeOf(resNullable).toEqualTypeOf<Validation<"is_null", string>>();

	const nullLiteral = null;
	const resNull = Validation.from.nullable(() => "is_null" as const)(nullLiteral);

	expectTypeOf(resNull).toEqualTypeOf<Validation<"is_null", never>>();

	const undefLiteral = undefined;
	const resUndef = Validation.from.nullable(() => "is_null" as const)(undefLiteral);

	expectTypeOf(resUndef).toEqualTypeOf<Validation<"is_null", never>>();

	// from.Maybe
	const maybeVal: Maybe<number> = constTruthyBool() ? Maybe.make.some(42) : Maybe.make.none();
	const resFromMaybe = Validation.from.Maybe(() => "missing" as const)(maybeVal);

	expectTypeOf(resFromMaybe).toEqualTypeOf<Validation<"missing", number>>();

	// from.Result
	const resultVal: Result<string, number> = constTruthyBool() ? Result.make.ok(42) : Result.make.err("err");
	const resFromResult = Validation.from.Result(resultVal);

	expectTypeOf(resFromResult).toEqualTypeOf<Validation<string, number>>();
});

test("to converters: converts Validation to Result and Maybe", () => {
	const naturalUnion: Validation<string, number> = constTruthyBool()
		? Validation.make.passed(42)
		: Validation.make.failed("err");

	// to.Result uncurried
	const toResultDirect = Validation.to.Result(naturalUnion);

	expectTypeOf(toResultDirect).toEqualTypeOf<Result<readonly [string, ...string[]], number>>();

	// to.Result curried
	const toResultCurried = pipe(naturalUnion, Validation.to.Result((errors) => errors.join("; ")));

	expectTypeOf(toResultCurried).toEqualTypeOf<Result<string, number>>();

	// to.Maybe
	const toMaybe = Validation.to.Maybe(naturalUnion);

	expectTypeOf(toMaybe).toEqualTypeOf<Maybe<number>>();
});

test("struct: preserves heterogeneous error unions and object shapes", () => {
	const valA: Validation<"ERR_A", number> = constTruthyBool()
		? Validation.make.passed(1)
		: Validation.make.failed("ERR_A");
	const valB: Validation<"ERR_B", string> = constTruthyBool()
		? Validation.make.passed("foo")
		: Validation.make.failed("ERR_B");

	const structured = Validation.struct({ a: valA, b: valB });

	expectTypeOf(structured).toEqualTypeOf<Validation<"ERR_A" | "ERR_B", { a: number; b: string; }>>();
});

test("struct: extracts channels from concrete variants with a never fallback", () => {
	const passedOnly = Validation.struct({ abc: Validation.make.passed(42) });

	expectTypeOf(passedOnly).toEqualTypeOf<Validation<never, { abc: number; }>>();

	const empty = Validation.struct({});

	expectTypeOf(empty).toEqualTypeOf<Validation<never, {}>>();

	const failedOnly = Validation.struct({ abc: Validation.make.failed("boom" as const) });

	expectTypeOf(failedOnly).toEqualTypeOf<Validation<"boom", { abc: never; }>>();
});

test("keyed: narrows validated object properties when check passes", () => {
	const validateUser = Validation.keyed.make({
		name: (s: string) => (s.length > 0 ? Validation.make.passed(s) : Validation.make.failed("Name required")),
		age: (n: number) => (n >= 18 ? Validation.make.passed(n) : Validation.make.failed("Must be 18+")),
	});

	const res = validateUser({ name: "Alice", age: 30 });
	if (Validation.keyed.is.passed(res)) {
		expectTypeOf(res.name).toEqualTypeOf<Validation.Passed<string>>();
		expectTypeOf(res.age).toEqualTypeOf<Validation.Passed<number>>();
	}

	const hasFailed = Validation.keyed.is.failed(res);

	expectTypeOf(hasFailed).toEqualTypeOf<boolean>();

	const errors = Validation.keyed.getErrors(res);

	expectTypeOf(errors).toEqualTypeOf<
		Maybe<Validation.KeyedErrors<{ name: string; age: number; }, "Name required" | "Must be 18+">>
	>();

	const passedFields = Validation.keyed.getPassed(res);

	expectTypeOf(passedFields).toEqualTypeOf<Maybe<{ name: string; age: number; }>>();

	const validateUserTyped = Validation.keyed.make<{ name: string; age: number; }, string>({
		name: (s) => (s.length > 0 ? Validation.make.passed(s) : Validation.make.failed("Name required")),
		age: (n) => (n >= 18 ? Validation.make.passed(n) : Validation.make.failed("Must be 18+")),
	});
	const resTyped = validateUserTyped({ name: "Bob", age: 25 });
	const typedErrors = Validation.keyed.getErrors(resTyped);

	expectTypeOf(typedErrors).toEqualTypeOf<Maybe<Validation.KeyedErrors<{ name: string; age: number; }, string>>>();
});

test("keyed: accepts interface-typed input without an index signature", () => {
	interface Profile {
		readonly name: string;
		readonly age: number;
	}

	const validate = Validation.keyed.make<Profile>({
		name: (value) => Validation.make.passed(value),
		age: (value) => Validation.make.passed(value),
	});
	const result = validate({ name: "Alice", age: 30 });

	expectTypeOf(result).toEqualTypeOf<Validation.KeyedResult<Profile, unknown>>();
});

test("negative: flags missing match handlers, invalid transforms, and variant incompatibilities", () => {
	const naturalUnion: Validation<string, number> = constTruthyBool()
		? Validation.make.passed(42)
		: Validation.make.failed("err");

	// @ts-expect-error Missing 'failed' handler in match cases
	expectTypeOf(Validation.match({ passed: (n: number) => n })).toBeFunction();

	// @ts-expect-error Missing 'passed' handler in match cases
	expectTypeOf(Validation.match({ failed: (errors: readonly [string, ...string[]]) => errors.length })).toBeFunction();

	// @ts-expect-error Map transform must be a function
	expectTypeOf(Validation.map(123)(naturalUnion)).toBeObject();

	// @ts-expect-error Validation.make.passed requires an argument
	expectTypeOf(Validation.make.passed()).toBeObject();

	// @ts-expect-error Validation.make.failed requires an argument
	expectTypeOf(Validation.make.failed()).toBeObject();

	// @ts-expect-error Validation.tryCatch requires options.onError
	expectTypeOf(Validation.tryCatch(() => 42)).toBeObject();

	// @ts-expect-error Struct field values must be Validation instances
	expectTypeOf(Validation.struct({ a: 123 })).toBeObject();

	// @ts-expect-error Validation.Passed does not expose an 'errors' property
	expectTypeOf(Validation.make.passed(42).errors).toBeUndefined();

	// @ts-expect-error Validation.Failed does not expose a 'value' property
	expectTypeOf(Validation.make.failed("err").value).toBeUndefined();

	// @ts-expect-error Passed cannot be assigned to Failed
	const _passedAsFailed: Validation.Failed<string> = Validation.make.passed(42);

	// @ts-expect-error Failed cannot be assigned to Passed
	const _failedAsPassed: Validation.Passed<number> = Validation.make.failed("err");
});

test("to.Result: curried converter preserves the value channel", () => {
	const convert = Validation.to.Result((errors: readonly [string, ...string[]]) => errors.join(","));
	const result = convert(Validation.make.passed(1));

	expectTypeOf(result).toEqualTypeOf<Result<string, number>>();
});

test("from: absent single-variant channels default to never", () => {
	expectTypeOf(Validation.from.Maybe(() => "missing")(Maybe.make.none())).toEqualTypeOf<Validation<"missing", never>>();
	expectTypeOf(Validation.from.Result(Result.make.err("failed"))).toEqualTypeOf<Validation<"failed", never>>();
});

test("apply: a Failed argument keeps the wrapped function assignable in direct curried calls", () => {
	const length = (text: string) => text.length;

	expectTypeOf(Validation.apply(Validation.make.failed("bad"))(Validation.make.passed(length))).toEqualTypeOf<
		Validation<"bad", number>
	>();
});

test("struct: accepts interface-typed records of containers", () => {
	interface LoginForm {
		name: Validation<string, string>;
		age: Validation<string, number>;
	}
	const form: LoginForm = { name: Validation.make.passed("a"), age: Validation.make.passed(1) };

	expectTypeOf(Validation.struct(form)).toEqualTypeOf<Validation<string, { name: string; age: number; }>>();
});

test("matchValue: keeps handler payload channels typed", () => {
	type Profile = { email: string; };
	const profile = { email: "alice@example.com" };
	const validation = constTruthyBool() ? Validation.make.passed(profile) : Validation.make.failedAll(["invalid email"]);

	const out = Validation.matchValue(validation, {
		passed: (value) => {
			expectTypeOf(value).toEqualTypeOf<Profile>();

			return value.email;
		},
		failed: (errors) => {
			expectTypeOf(errors).toEqualTypeOf<readonly [string, ...string[]]>();

			return errors.join("; ");
		},
	});

	expectTypeOf(out).toEqualTypeOf<string>();
});

test("matchValue: collapses same-type handler returns", () => {
	const profile = { email: "alice@example.com" };
	const validation = constTruthyBool() ? Validation.make.passed(profile) : Validation.make.failedAll(["invalid email"]);

	const summary = Validation.matchValue(validation, {
		passed: (value) => value.email,
		failed: (errors) => errors.join("; "),
	});

	expectTypeOf(summary).toEqualTypeOf<string>();
});

test("match: pipe form unifies disjoint handler returns when one return is annotated", () => {
	type Profile = { email: string; };
	const profile = { email: "alice@example.com" };
	const validation = constTruthyBool() ? Validation.make.passed(profile) : Validation.make.failedAll(["invalid email"]);

	const out = pipe(
		validation,
		Validation.match({ passed: (value): Profile | readonly [string, ...string[]] => value, failed: (errors) => errors }),
	);

	expectTypeOf(out).toEqualTypeOf<Profile | readonly [string, ...string[]]>();
});

test("matchValue: widens unrelated handler returns to their union", () => {
	type Profile = { email: string; };
	const profile = { email: "alice@example.com" };
	const validation = constTruthyBool() ? Validation.make.passed(profile) : Validation.make.failedAll(["invalid email"]);

	const out = Validation.matchValue(validation, { passed: (value) => value, failed: (errors) => errors });

	expectTypeOf(out).toEqualTypeOf<Profile | readonly [string, ...string[]]>();
});

test("matchValue: unifies array results as a mutable array", () => {
	const tag = String("staff");
	const validation: Validation<string, { name: string; }> = constTruthyBool()
		? Validation.make.passed({ name: tag })
		: Validation.make.failed("bad");

	const tags = Validation.matchValue(validation, { passed: (value) => [value.name], failed: () => [] });
	tags.push("admin");
	const sendToApi = (_items: string[]): void => {};
	sendToApi(tags);

	expectTypeOf(tags).toEqualTypeOf<string[]>();
});

test("matchValue: widens nested handler arrays while preserving discriminants", () => {
	const profile = { name: "Alice" };
	const validation: Validation<string, { name: string; }> = constTruthyBool()
		? Validation.make.passed(profile)
		: Validation.make.failed("bad");

	const view = Validation.matchValue(validation, {
		passed: (value) => ({ kind: "valid", tags: [value.name], meta: { state: "ready" } }),
		failed: (errors) => ({ kind: "invalid", errors }),
	});

	expectTypeOf(view).toEqualTypeOf<
		{ readonly kind: "valid"; readonly tags: [string]; readonly meta: { readonly state: "ready"; }; } | {
			readonly kind: "invalid";
			readonly errors: readonly [string, ...string[]];
		}
	>();

	if (view.kind === "valid") {
		view.tags.push("admin");

		expectTypeOf(view.meta.state).toEqualTypeOf<"ready">();
	}
});

test("match: curried pipe form infers payload channels from the piped data", () => {
	const profile = { email: "alice@example.com" };
	const validation = constTruthyBool() ? Validation.make.passed(profile) : Validation.make.failedAll(["invalid email"]);

	const rendered = pipe(
		validation,
		Validation.match({ passed: (value) => value.email, failed: (errors) => errors.join("; ") }),
	);

	expectTypeOf(rendered).toEqualTypeOf<string>();
});

test("negative: matchValue cases must be exhaustive", () => {
	const profile = { email: "alice@example.com" };
	const validation = constTruthyBool() ? Validation.make.passed(profile) : Validation.make.failedAll(["invalid email"]);

	// @ts-expect-error Missing 'failed' handler in matchValue cases
	expectTypeOf(Validation.matchValue(validation, { passed: (value) => value })).toBeObject();
});

test("struct: marks required fields that can be undefined as optional in the output", () => {
	const avatar: Validation<string, string> | undefined = constTruthyBool() ? Validation.make.passed("url") : undefined;
	const structured = Validation.struct({ avatar, name: Validation.make.passed("Alice") });

	expectTypeOf(structured).toEqualTypeOf<Validation<never, { avatar?: string | undefined; name: string; }>>();
});

test("struct: accepts generic record wrappers, wrapped length fields, and rejects arrays", () => {
	const generic = <T extends Record<string, Validation<string, number>>>(fields: T) => Validation.struct(fields);
	const a: Validation<string, number> = constTruthyBool() ? Validation.make.passed(1) : Validation.make.failed("e");
	const b: Validation<string, number> = constTruthyBool() ? Validation.make.passed(2) : Validation.make.failed("e");
	const wrapped = generic({ a, b });

	expectTypeOf(wrapped).toEqualTypeOf<Validation<string, { a: number; b: number; }>>();

	const withLength = Validation.struct({ length: Validation.make.passed(1), name: Validation.make.passed("x") });

	expectTypeOf(withLength).toEqualTypeOf<Validation<never, { length: number; name: string; }>>();

	// @ts-expect-error arrays are not records of validations
	Validation.struct([Validation.make.passed(1)]);
	// @ts-expect-error unwrapped fields are rejected
	Validation.struct({ a: "raw" });
});

test("struct: validates numeric keys and disjoint union branches", () => {
	const numeric = Validation.struct({ name: Validation.make.passed("Alice"), 42: Validation.make.passed(7) });

	expectTypeOf(numeric).toEqualTypeOf<Validation<never, { name: string; 42: number; }>>();

	type Disjoint = { readonly email: Validation<string, string>; } | { readonly age: Validation<string, number>; };
	const disjoint: Disjoint = constTruthyBool()
		? { email: Validation.make.passed("a") }
		: { age: Validation.make.passed(42) };
	const disjointResult = Validation.struct(disjoint);

	expectTypeOf(disjointResult).toEqualTypeOf<
		Validation<string, { readonly email: string; } | { readonly age: number; }>
	>();

	// @ts-expect-error numeric key must hold a Validation
	Validation.struct({ name: Validation.make.passed("Alice"), 42: "raw" });
	// @ts-expect-error a union branch that is not a Validation record must be rejected
	Validation.struct(constTruthyBool() ? { email: Validation.make.passed("a") } : { age: 42 } as const);
});

test("recover: translating errors retains the passed type", () => {
	const source = constTruthyBool() ? Validation.make.passed(1) : Validation.make.failed("bad");

	expectTypeOf(pipe(source, Validation.recover(() => Validation.make.failed("invalid")))).toEqualTypeOf<
		Validation<"invalid", number>
	>();
	expectTypeOf(pipe(source, Validation.recoverUnless(() => false, () => Validation.make.failed("invalid"))))
		.toEqualTypeOf<Validation<"bad" | "invalid", number>>();
});

test("match: mixed sync and async handlers widen to the union of their returns", () => {
	const validation: Validation<string, number> = constTruthyBool()
		? Validation.make.passed(1)
		: Validation.make.failed("e");
	const mixed = pipe(
		validation,
		Validation.match({ passed: async (value: number) => await Promise.resolve(value * 2), failed: () => 0 }),
	);

	expectTypeOf(mixed).toEqualTypeOf<Promise<number> | number>();
});

test("struct: dynamic dictionary keys stay optional", () => {
	const fields: Record<string, Validation<string, number>> = { x: Validation.make.passed(1) };
	const struct = Validation.struct(fields);

	if (struct.kind === "Passed") {
		expectTypeOf(struct.value.x).toEqualTypeOf<number | undefined>();

		// @ts-expect-error — an unproven dictionary key is not a number
		struct.value.missing.toFixed();
	}
});

test("matchValue & match: preserve handler object-literal discriminants", () => {
	const validation: Validation<string, number> = constTruthyBool()
		? Validation.make.passed(1)
		: Validation.make.failed("bad");

	const direct = Validation.matchValue(validation, {
		passed: (value) => ({ kind: "passed", value }),
		failed: (errors) => ({ kind: "failed", errors }),
	});

	expectTypeOf(direct).toEqualTypeOf<
		{ readonly kind: "passed"; readonly value: number; } | {
			readonly kind: "failed";
			readonly errors: readonly [string, ...string[]];
		}
	>();

	const piped = pipe(
		validation,
		Validation.match({
			passed: (value) => ({ kind: "passed", value }),
			failed: (errors) => ({ kind: "failed", errors }),
		}),
	);

	expectTypeOf(piped).toEqualTypeOf<
		{ readonly kind: "passed"; readonly value: number; } | {
			readonly kind: "failed";
			readonly errors: readonly [string, ...string[]];
		}
	>();
});

test("matchValue: a single-variant input types the absent handler channel as never", () => {
	const out = Validation.matchValue(Validation.make.passed(1), {
		passed: (value) => value + 1,
		failed: (errors) => {
			expectTypeOf(errors).toEqualTypeOf<readonly [never, ...never[]]>();

			return 0;
		},
	});

	expectTypeOf(out).toEqualTypeOf<number>();
});

test("to.Result: bare pipe keeps validation channels and direct call keeps the error list", () => {
	const validation: Validation<string, number> = constTruthyBool()
		? Validation.make.passed(1)
		: Validation.make.failed("err");

	const bare = pipe(validation, Validation.to.Result);

	expectTypeOf(bare).toEqualTypeOf<Result<readonly [string, ...string[]], number>>();

	const direct = Validation.to.Result(validation);

	expectTypeOf(direct).toEqualTypeOf<Result<readonly [string, ...string[]], number>>();
});

test("match: annotated standalone cases infer channels and each return", () => {
	const validation: Validation<string, number> = constTruthyBool()
		? Validation.make.passed(1)
		: Validation.make.failed("err");

	const tagged = Validation.match({
		passed: (value: number) => ({ kind: "passed", value }),
		failed: (errors: readonly [string, ...string[]]) => ({ kind: "failed", errors }),
	})(validation);

	expectTypeOf(tagged).toEqualTypeOf<
		{ readonly kind: "passed"; readonly value: number; } | {
			readonly kind: "failed";
			readonly errors: readonly [string, ...string[]];
		}
	>();

	const label = Validation.match({
		passed: (value: number) => `id: ${value}`,
		failed: (errors: readonly [string, ...string[]]) => errors.join("; "),
	})(validation);

	expectTypeOf(label).toEqualTypeOf<string>();

	const standalone = Validation.match({ passed: () => "ok", failed: () => "bad" });

	expectTypeOf(standalone(validation)).toEqualTypeOf<string>();

	const piped = pipe(
		validation,
		Validation.match({
			passed: (value: number) => `id: ${value}`,
			failed: (errors: readonly [string, ...string[]]) => errors.join("; "),
		}),
	);

	expectTypeOf(piped).toEqualTypeOf<string>();

	const explicit = Validation.match<string, number, string>({
		passed: (value) => `id: ${value}`,
		failed: (errors) => errors.join("; "),
	});

	expectTypeOf(explicit).toEqualTypeOf<(validation: Validation<string, number>) => string>();
});

test("match: shared-return overload normalises the handler return", () => {
	const literal = Validation.match<string, number, "passed" | "failed">({
		passed: () => "passed",
		failed: () => "failed",
	});

	expectTypeOf(literal).toEqualTypeOf<(validation: Validation<string, number>) => string>();

	const tagged = Validation.match<
		string,
		number,
		{ kind: "passed"; value: number; } | { kind: "failed"; errors: readonly [string, ...string[]]; }
	>({ passed: (value) => ({ kind: "passed", value }), failed: (errors) => ({ kind: "failed", errors }) });

	expectTypeOf(tagged).toEqualTypeOf<
		(
			validation: Validation<string, number>,
		) => { kind: "passed"; value: number; } | { kind: "failed"; errors: readonly [string, ...string[]]; }
	>();

	const explicit = Validation.match<string, number, string>({
		passed: (value) => `id: ${value}`,
		failed: (errors) => errors.join("; "),
	});

	expectTypeOf(explicit).toEqualTypeOf<(validation: Validation<string, number>) => string>();
});

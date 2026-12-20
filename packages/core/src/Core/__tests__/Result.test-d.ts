import { constTruthyBool } from "#test-utils";
import { expectTypeOf, test } from "vitest";
import { pipe } from "../../Composition/pipe.ts";
import { Brand } from "../../Types/Brand.ts";
import { Duration } from "../../Types/Duration.ts";
import { Maybe } from "../Maybe.ts";
import type { Predicate } from "../Predicate.ts";
import type { Refinement } from "../Refinement.ts";
import { Result } from "../Result.ts";
import { Validation } from "../Validation.ts";

test("make: infers precise variant types for Ok and Err", () => {
	const okVal = Result.make.ok(42);

	expectTypeOf(okVal).toEqualTypeOf<Result.Ok<number>>();
	expectTypeOf(okVal.value).toEqualTypeOf<number>();

	const errVal = Result.make.err("failed");

	expectTypeOf(errVal).toEqualTypeOf<Result.Err<"failed">>();
	expectTypeOf(errVal.error).toEqualTypeOf<"failed">();
});

test("is guards: narrows Result to Ok and Err variant subtypes", () => {
	const naturalUnion: Result<string, number> = constTruthyBool() ? Result.make.ok(42) : Result.make.err("err");

	if (Result.is.ok(naturalUnion)) {
		expectTypeOf(naturalUnion).toEqualTypeOf<Result.Ok<number>>();
		expectTypeOf(naturalUnion.value).toEqualTypeOf<number>();
	} else {
		expectTypeOf(naturalUnion).toEqualTypeOf<Result.Err<string>>();
		expectTypeOf(naturalUnion.error).toEqualTypeOf<string>();
	}

	if (Result.is.err(naturalUnion)) {
		expectTypeOf(naturalUnion).toEqualTypeOf<Result.Err<string>>();
	} else {
		expectTypeOf(naturalUnion).toEqualTypeOf<Result.Ok<number>>();
	}
});

test("tryCatch: wraps fallible synchronous thunk into Result with typed error", () => {
	const result = Result.tryCatch(() => 42, {
		onError: (err: unknown) => (err instanceof Error ? err.message : String(err)),
	});

	expectTypeOf(result).toEqualTypeOf<Result<string, number>>();
});

test("map / mapError: preserves natural union and propagates channels", () => {
	const naturalUnion: Result<string, number> = constTruthyBool() ? Result.make.ok(42) : Result.make.err("err");

	const mapped = pipe(naturalUnion, Result.map((n) => n.toString()));

	expectTypeOf(mapped).toEqualTypeOf<Result<string, string>>();

	const mappedErr = pipe(naturalUnion, Result.mapError((err) => err.length));

	expectTypeOf(mappedErr).toEqualTypeOf<Result<number, number>>();
});

test("chain: unifies error channels across pipelines", () => {
	const naturalUnion: Result<"ERR_A", number> = constTruthyBool() ? Result.make.ok(42) : Result.make.err("ERR_A");

	const chained = pipe(
		naturalUnion,
		Result.chain((n) => (n > 0 ? Result.make.ok(n.toString()) : Result.make.err("ERR_B" as const))),
	);

	expectTypeOf(chained).toEqualTypeOf<Result<"ERR_A" | "ERR_B", string>>();
});

test("match: produces unified return type from exhaustive handlers", () => {
	const naturalUnion: Result<string, number> = constTruthyBool() ? Result.make.ok(42) : Result.make.err("err");

	const outcome = pipe(naturalUnion, Result.match({ ok: (val) => val > 0, err: (err) => err.length > 0 }));

	expectTypeOf(outcome).toEqualTypeOf<boolean>();
});

test("getOrElse: extracts value or widens return type with fallback thunk", () => {
	const naturalUnion: Result<string, number> = constTruthyBool() ? Result.make.ok(42) : Result.make.err("err");

	const valSameType = pipe(naturalUnion, Result.getOrElse(() => 0));

	expectTypeOf(valSameType).toEqualTypeOf<number>();

	const valWider = pipe(naturalUnion, Result.getOrElse((): null => null));

	expectTypeOf(valWider).toEqualTypeOf<number | null>();
});

test("apply: widens error types across independent evaluations", () => {
	const fnResult: Result<"ERR_FN", (n: number) => string> = constTruthyBool()
		? Result.make.ok((n: number) => String(n))
		: Result.make.err("ERR_FN");
	const argResult: Result<"ERR_ARG", number> = constTruthyBool() ? Result.make.ok(123) : Result.make.err("ERR_ARG");
	const result = pipe(fnResult, Result.apply(argResult));

	expectTypeOf(result).toEqualTypeOf<Result<"ERR_FN" | "ERR_ARG", string>>();
});

test("recover & recoverUnless: preserves or widens recovery error and value types", () => {
	const initial: Result<"INIT_ERR", number> = constTruthyBool() ? Result.make.ok(42) : Result.make.err("INIT_ERR");

	const recovered = pipe(
		initial,
		Result.recover((_e) => (constTruthyBool() ? Result.make.ok("fallback") : Result.make.err("RECOVER_ERR" as const))),
	);

	expectTypeOf(recovered).toEqualTypeOf<Result<"RECOVER_ERR", number | string>>();

	const infallibleRecovered = pipe(initial, Result.recover((_e) => Result.make.ok("fallback")));

	expectTypeOf(infallibleRecovered).toEqualTypeOf<Result<never, number | string>>();

	const recoveredUnless = pipe(initial, Result.recoverUnless((e) => e === "INIT_ERR", () => Result.make.ok("fallback")));

	expectTypeOf(recoveredUnless).toEqualTypeOf<Result<"INIT_ERR", number | string>>();
});

test("mapBoth: simultaneously transforms error and value channels", () => {
	const initial: Result<string, number> = constTruthyBool() ? Result.make.ok(42) : Result.make.err("fail");

	const mapped = pipe(initial, Result.mapBoth((err) => err.length, (val) => val > 0));

	expectTypeOf(mapped).toEqualTypeOf<Result<number, boolean>>();
});

test("tap & tapError: preserve exact channel types through side effects", () => {
	const naturalUnion: Result<"ERR", number> = constTruthyBool() ? Result.make.ok(42) : Result.make.err("ERR");

	const tapped = pipe(naturalUnion, Result.tap((_n) => {}));

	expectTypeOf(tapped).toEqualTypeOf<Result<"ERR", number>>();

	const tappedErr = pipe(naturalUnion, Result.tapError((_e) => {}));

	expectTypeOf(tappedErr).toEqualTypeOf<Result<"ERR", number>>();
});

test("from converters: converts nullable, Predicate, Maybe, and Validation to Result", () => {
	const isString = (val: unknown): val is string => typeof val === "string";
	const lifted = Result.from.Predicate(isString, () => "not a string" as const);

	expectTypeOf(lifted("hello")).toEqualTypeOf<Result<"not a string", string>>();

	const naturalUnion: Result<"ERR_INIT", unknown> = constTruthyBool()
		? Result.make.ok("hello")
		: Result.make.err("ERR_INIT");
	const ensured = pipe(naturalUnion, Result.ensure(isString, () => "NOT_STRING" as const));

	expectTypeOf(ensured).toEqualTypeOf<Result<"ERR_INIT" | "NOT_STRING", string>>();

	// from.nullable
	const nullableVal: string | null = "abc";
	const resNullable = Result.from.nullable(() => "is_null" as const)(nullableVal);

	expectTypeOf(resNullable).toEqualTypeOf<Result<"is_null", string>>();

	const nullLiteral = null;
	const resNull = Result.from.nullable(() => "is_null" as const)(nullLiteral);

	expectTypeOf(resNull).toEqualTypeOf<Result<"is_null", never>>();

	// from.Maybe
	const maybeVal: Maybe<number> = constTruthyBool() ? Maybe.make.some(42) : Maybe.make.none();
	const resFromMaybe = Result.from.Maybe(() => "missing" as const)(maybeVal);

	expectTypeOf(resFromMaybe).toEqualTypeOf<Result<"missing", number>>();

	// from.Validation
	const validationVal: Validation<string, number> = constTruthyBool()
		? Validation.make.passed(42)
		: Validation.make.failed("fail");
	const resFromValidation = Result.from.Validation((errors) => errors.join("; "))(validationVal);

	expectTypeOf(resFromValidation).toEqualTypeOf<Result<string, number>>();
});

test("to converters & sequence: converts Result to Maybe/Validation and swaps contexts", () => {
	const res: Result<string, number> = constTruthyBool() ? Result.make.ok(42) : Result.make.err("err");

	const toMaybe = Result.to.Maybe(res);

	expectTypeOf(toMaybe).toEqualTypeOf<Maybe<number>>();

	const toValidation = Result.to.Validation(res);

	expectTypeOf(toValidation).toEqualTypeOf<Validation<string, number>>();

	// sequence.Maybe
	const resMaybe: Result<string, Maybe<number>> = constTruthyBool()
		? Result.make.ok(Maybe.make.some(42))
		: Result.make.err("err");
	const sequenced = Result.sequence.Maybe(resMaybe);

	expectTypeOf(sequenced).toEqualTypeOf<Maybe<Result<string, number>>>();
});

test("struct: preserves heterogeneous error unions and object shapes", () => {
	const resA: Result<"ERR_A", number> = constTruthyBool() ? Result.make.ok(1) : Result.make.err("ERR_A");
	const resB: Result<"ERR_B", string> = constTruthyBool() ? Result.make.ok("foo") : Result.make.err("ERR_B");

	const structured = Result.struct({ a: resA, b: resB });

	expectTypeOf(structured).toEqualTypeOf<Result<"ERR_A" | "ERR_B", { a: number; b: string; }>>();
});

test("struct: extracts channels from concrete variants with a never fallback", () => {
	const okOnly = Result.struct({ value: Result.make.ok(42) });

	expectTypeOf(okOnly).toEqualTypeOf<Result<never, { value: number; }>>();

	const empty = Result.struct({});

	expectTypeOf(empty).toEqualTypeOf<Result<never, {}>>();

	const errOnly = Result.struct({ value: Result.make.err("boom" as const) });

	expectTypeOf(errOnly).toEqualTypeOf<Result<"boom", { value: never; }>>();
});

test("assign & assignTo: accumulates pipeline object record correctly", () => {
	const resA: Result<"ERR_A", number> = constTruthyBool() ? Result.make.ok(1) : Result.make.err("ERR_A");

	const bound = pipe(
		resA,
		Result.assignTo("a"),
		Result.assign("b", ({ a }) => (a > 0 ? Result.make.ok(a.toString()) : Result.make.err("ERR_B" as const))),
	);

	expectTypeOf(bound).toEqualTypeOf<Result<"ERR_A" | "ERR_B", { a: number; } & { b: string; }>>();
	expectTypeOf(bound).toMatchTypeOf<Result<"ERR_A" | "ERR_B", { a: number; b: string; }>>();
});

test("assign: appends new keys only — existing keys and primitive accumulators are rejected", () => {
	const resA: Result<"ERR_A", number> = constTruthyBool() ? Result.make.ok(1) : Result.make.err("ERR_A");

	const bound = pipe(
		resA,
		Result.assignTo("a"),
		Result.assign("b", ({ a }) => (a > 0 ? Result.make.ok(a + 1) : Result.make.err("ERR_B" as const))),
	);

	expectTypeOf(bound).toEqualTypeOf<Result<"ERR_A" | "ERR_B", { a: number; } & { b: number; }>>();

	// @ts-expect-error — "a" already exists on the accumulator; use map to update a field
	const updated = pipe(Result.make.ok({ a: 1 }), Result.assign("a", () => Result.make.ok(2)));

	expectTypeOf(updated).toBeObject();

	// @ts-expect-error — the accumulator must be an object, not a primitive
	expectTypeOf(Result.assign("label", (n: number) => Result.make.ok(n))).toBeFunction();
});

test("assign: rejects keys present on any union branch", () => {
	type Account = { kind: "guest"; guestId: string; } | { kind: "member"; userId: string; };
	const guest = (): Account => ({ kind: "guest", guestId: "g1" });
	const member = (): Account => ({ kind: "member", userId: "u1" });
	const account: Result<never, Account> = constTruthyBool() ? Result.make.ok(member()) : Result.make.ok(guest());

	// @ts-expect-error — `userId` already exists on the member branch
	const overwritten = pipe(account, Result.assign("userId", () => Result.make.ok(123)));

	expectTypeOf(overwritten).toBeObject();
});

test("negative: flags missing match handlers, invalid transforms, and variant incompatibilities", () => {
	const naturalUnion: Result<string, number> = constTruthyBool() ? Result.make.ok(42) : Result.make.err("err");

	// @ts-expect-error Missing 'err' handler in match cases
	expectTypeOf(Result.match({ ok: (n: number) => n })).toBeFunction();

	// @ts-expect-error Missing 'ok' handler in match cases
	expectTypeOf(Result.match({ err: (s: string) => s })).toBeFunction();

	// @ts-expect-error Map transform must be a function
	expectTypeOf(Result.map(123)(naturalUnion)).toBeObject();

	// @ts-expect-error Chain transform must return a Result, not a bare primitive
	expectTypeOf(Result.chain((n: number) => n * 2)(naturalUnion)).toBeObject();

	// @ts-expect-error Result.make.ok requires an argument
	expectTypeOf(Result.make.ok()).toBeObject();

	// @ts-expect-error Result.make.err requires an argument
	expectTypeOf(Result.make.err()).toBeObject();

	// @ts-expect-error Struct field values must be Result instances
	expectTypeOf(Result.struct({ a: 123 })).toBeObject();

	// @ts-expect-error Result.tryCatch requires options.onError
	expectTypeOf(Result.tryCatch(() => 42)).toBeObject();

	// @ts-expect-error Result.Ok does not expose an 'error' property
	expectTypeOf(Result.make.ok(42).error).toBeUndefined();

	// @ts-expect-error Result.Err does not expose a 'value' property
	expectTypeOf(Result.make.err("err").value).toBeUndefined();

	// @ts-expect-error Ok cannot be assigned to Err
	const _okAsErr: Result.Err<string> = Result.make.ok(42);

	// @ts-expect-error Err cannot be assigned to Ok
	const _errAsOk: Result.Ok<number> = Result.make.err("err");
});

test("chain: infallible transform preserves the upstream error channel", () => {
	const result: Result<"err", number> = constTruthyBool() ? Result.make.ok(1) : Result.make.err("err");
	const chained = pipe(result, Result.chain((n) => Result.make.ok(n + 1)));

	expectTypeOf(chained).toEqualTypeOf<Result<"err", number>>();
});

test("converters: single-variant channels default to never", () => {
	const error = Result.make.err("failed");

	expectTypeOf(Result.to.Maybe(error)).toEqualTypeOf<Maybe<never>>();
	expectTypeOf(Result.to.Validation(error)).toEqualTypeOf<Validation<"failed", never>>();
});

test("apply: a failure-variant argument keeps the wrapped function assignable in direct curried calls", () => {
	const add = (a: number) => (b: number) => a + b;
	const supply = Result.apply(Result.make.err("bad"));

	expectTypeOf(supply(Result.make.ok(add))).toEqualTypeOf<Result<"bad", (b: number) => number>>();
});

test("struct: accepts interface-typed records of containers", () => {
	interface Form {
		name: Result<string, string>;
		age: Result<string, number>;
	}
	const form: Form = { name: Result.make.ok("a"), age: Result.make.ok(1) };

	expectTypeOf(Result.struct(form)).toEqualTypeOf<Result<string, { name: string; age: number; }>>();
});

test("from.Predicate: accepts declared Predicate values through the plain overload", () => {
	const isPositive: Predicate<number> = (value) => value > 0;
	const made = Result.from.Predicate(isPositive, () => "not positive" as const)(5);

	expectTypeOf(made).toEqualTypeOf<Result<"not positive", number>>();
});

test("ensure: accepts declared Refinement values", () => {
	const isString: Refinement<unknown, string> = (value): value is string => typeof value === "string";
	const input: Result<"ERR_INIT", unknown> = constTruthyBool() ? Result.make.ok("hello") : Result.make.err("ERR_INIT");
	const ensured = pipe(input, Result.ensure(isString, () => "NOT_STRING" as const));

	expectTypeOf(ensured).toEqualTypeOf<Result<"ERR_INIT" | "NOT_STRING", string>>();
});

test("matchValue: keeps handler payload channels typed", () => {
	type User = { name: string; };
	type FetchError = { code: number; message: string; };
	const user = { name: "Alice" };
	const fetchError = { code: 404, message: "Not Found" };
	const result = constTruthyBool() ? Result.make.ok(user) : Result.make.err(fetchError);

	const out = Result.matchValue(result, {
		ok: (value) => {
			expectTypeOf(value).toEqualTypeOf<User>();

			return value.name;
		},
		err: (error) => {
			expectTypeOf(error).toEqualTypeOf<FetchError>();

			return error.message;
		},
	});

	expectTypeOf(out).toEqualTypeOf<string>();
});

test("matchValue: collapses same-type handler returns", () => {
	const user = { name: "Alice" };
	const fetchError = { code: 404, message: "Not Found" };
	const result = constTruthyBool() ? Result.make.ok(user) : Result.make.err(fetchError);

	const message = Result.matchValue(result, { ok: (value) => value.name, err: (error) => error.message });

	expectTypeOf(message).toEqualTypeOf<string>();
});

test("match: pipe form unifies disjoint handler returns when one return is annotated", () => {
	type User = { name: string; };
	type FetchError = { code: number; message: string; };
	const user = { name: "Alice" };
	const fetchError = { code: 404, message: "Not Found" };
	const result = constTruthyBool() ? Result.make.ok(user) : Result.make.err(fetchError);

	const out = pipe(result, Result.match({ ok: (value): FetchError | User => value, err: (error) => error }));

	expectTypeOf(out).toEqualTypeOf<FetchError | User>();
});

test("matchValue: widens unrelated handler returns to their union", () => {
	type User = { name: string; };
	type FetchError = { code: number; message: string; };
	const user = { name: "Alice" };
	const fetchError = { code: 404, message: "Not Found" };
	const result = constTruthyBool() ? Result.make.ok(user) : Result.make.err(fetchError);

	const out = Result.matchValue(result, { ok: (value) => value, err: (error) => error });

	expectTypeOf(out).toEqualTypeOf<FetchError | User>();
});

test("matchValue: unifies array results as a mutable array", () => {
	const tag = String("staff");
	const result: Result<"bad", { name: string; }> = constTruthyBool()
		? Result.make.ok({ name: tag })
		: Result.make.err("bad");

	const tags = Result.matchValue(result, { ok: (value) => [value.name], err: () => [] });
	tags.push("admin");
	const sendToApi = (_items: string[]): void => {};
	sendToApi(tags);

	expectTypeOf(tags).toEqualTypeOf<string[]>();
});

test("matchValue: widens nested handler arrays while preserving discriminants, brands, and functions", () => {
	type UserId = Brand<"UserId", string>;
	const toUserId = Brand.wrap<"UserId", string>();
	const result: Result<"bad", { id: UserId; }> = constTruthyBool()
		? Result.make.ok({ id: toUserId("u1") })
		: Result.make.err("bad");

	const view = Result.matchValue(result, {
		ok: (user) => ({
			kind: "user",
			id: user.id,
			tags: ["active"],
			meta: { state: "ready", tags: [user.id] },
			since: new Date(),
			timeout: Duration.seconds(1),
			label: () => user.id,
		}),
		err: () => ({ kind: "failed", tags: ["error"] }),
	});

	expectTypeOf(view).toEqualTypeOf<
		{
			readonly kind: "user";
			readonly id: UserId;
			readonly tags: ["active"];
			readonly meta: { readonly state: "ready"; readonly tags: [UserId]; };
			readonly since: Date;
			readonly timeout: Duration;
			readonly label: () => UserId;
		} | { readonly kind: "failed"; readonly tags: ["error"]; }
	>();

	if (view.kind === "user") {
		view.tags.push("active");
		view.meta.tags.push(toUserId("u2"));

		expectTypeOf(view.meta.state).toEqualTypeOf<"ready">();
		expectTypeOf(view.label()).toEqualTypeOf<UserId>();
	}
});

test("match: curried pipe form infers payload channels from the piped data", () => {
	const user = { name: "Alice" };
	const fetchError = { code: 404, message: "Not Found" };
	const result = constTruthyBool() ? Result.make.ok(user) : Result.make.err(fetchError);

	const rendered = pipe(result, Result.match({ ok: (value) => value.name, err: (error) => error.message }));

	expectTypeOf(rendered).toEqualTypeOf<string>();
});

test("negative: matchValue cases must be exhaustive", () => {
	const user = { name: "Alice" };
	const fetchError = { code: 404, message: "Not Found" };
	const result = constTruthyBool() ? Result.make.ok(user) : Result.make.err(fetchError);

	// @ts-expect-error Missing 'err' handler in matchValue cases
	expectTypeOf(Result.matchValue(result, { ok: (value) => value })).toBeObject();
});

test("struct: marks required fields that can be undefined as optional in the output", () => {
	const avatar: Result<string, string> | undefined = constTruthyBool() ? Result.make.ok("url") : undefined;
	const structured = Result.struct({ avatar, name: Result.make.ok("Alice") });

	expectTypeOf(structured).toEqualTypeOf<Result<never, { avatar?: string | undefined; name: string; }>>();
});

test("struct: union record inputs keep branch-specific values and errors", () => {
	type Disjoint = { readonly email: Result<"bad-email", string>; } | { readonly age: Result<"bad-age", number>; };
	const disjoint: Disjoint = constTruthyBool() ? { email: Result.make.ok("a@b.c") } : { age: Result.make.ok(42) };
	const disjointResult = Result.struct(disjoint);

	expectTypeOf(disjointResult).toEqualTypeOf<
		Result<"bad-email" | "bad-age", { readonly email: string; } | { readonly age: number; }>
	>();

	type Shared = { readonly shared: Result<"bad", string>; readonly email: Result<"bad-email", string>; } | {
		readonly shared: Result<"bad", string>;
		readonly age: Result<"bad-age", number>;
	};
	const shared: Shared = constTruthyBool()
		? { shared: Result.make.ok("s"), email: Result.make.ok("e") }
		: { shared: Result.make.ok("s"), age: Result.make.ok(1) };
	const sharedResult = Result.struct(shared);

	expectTypeOf(sharedResult).toEqualTypeOf<
		Result<
			"bad" | "bad-email" | "bad-age",
			{ readonly shared: string; readonly email: string; } | { readonly shared: string; readonly age: number; }
		>
	>();
});

test("struct: accepts generic record wrappers, wrapped length fields, and rejects arrays", () => {
	const generic = <T extends Record<string, Result<string, number>>>(fields: T) => Result.struct(fields);
	const a: Result<string, number> = constTruthyBool() ? Result.make.ok(1) : Result.make.err("e");
	const b: Result<string, number> = constTruthyBool() ? Result.make.ok(2) : Result.make.err("e");
	const wrapped = generic({ a, b });

	expectTypeOf(wrapped).toEqualTypeOf<Result<string, { a: number; b: number; }>>();

	const withLength = Result.struct({ length: Result.make.ok(1), name: Result.make.ok("x") });

	expectTypeOf(withLength).toEqualTypeOf<Result<never, { length: number; name: string; }>>();

	// @ts-expect-error arrays are not records of results
	Result.struct([Result.make.ok(1)]);
	// @ts-expect-error readonly tuples are not records of results
	Result.struct([Result.make.ok(1)] as const);
	// @ts-expect-error unwrapped fields are rejected
	Result.struct({ a: "raw" });
});

test("struct: validates numeric keys and disjoint union branches", () => {
	const numeric = Result.struct({ name: Result.make.ok("Alice"), 42: Result.make.ok(7) });

	expectTypeOf(numeric).toEqualTypeOf<Result<never, { name: string; 42: number; }>>();

	type Disjoint = { readonly email: Result<"bad-email", string>; } | { readonly age: Result<"bad-age", number>; };
	const disjoint: Disjoint = constTruthyBool() ? { email: Result.make.ok("a@b.c") } : { age: Result.make.ok(42) };
	const disjointResult = Result.struct(disjoint);

	expectTypeOf(disjointResult).toEqualTypeOf<
		Result<"bad-email" | "bad-age", { readonly email: string; } | { readonly age: number; }>
	>();

	// @ts-expect-error numeric key must hold a Result
	Result.struct({ name: Result.make.ok("Alice"), 42: "raw" });
	// @ts-expect-error a union branch that is not a Result record must be rejected
	Result.struct(constTruthyBool() ? { email: Result.make.ok("a") } : { age: 42 } as const);
});

test("assignTo: one runtime choice produces one field", () => {
	type Field = { home: number; } | { office: number; };
	const select = (key: "home" | "office") => pipe(Result.make.ok(1), Result.assignTo(key));

	expectTypeOf(select("office")).toEqualTypeOf<Result<never, Field>>();
});

test("assign: a successful field preserves the original error and writes only the selected key", () => {
	const source = constTruthyBool() ? Result.make.ok({ id: 1 }) : Result.make.err("missing");
	const key = constTruthyBool() ? "home" : "office";
	const contact = pipe(source, Result.assign(key, ({ id }) => Result.make.ok(id.toString())));

	expectTypeOf(contact).toEqualTypeOf<Result<"missing", { id: number; } & ({ home: string; } | { office: string; })>>();
	expectTypeOf(pipe(Result.make.ok({ id: 1 }), Result.assign("name", () => Result.make.ok("Ada")))).toEqualTypeOf<
		Result<never, { id: number; } & { name: string; }>
	>();
});

test("recover: translating a failure retains the original success type", () => {
	const source = constTruthyBool() ? Result.make.ok(1) : Result.make.err("bad");

	expectTypeOf(pipe(source, Result.recover(() => Result.make.err("offline")))).toEqualTypeOf<
		Result<"offline", number>
	>();
	expectTypeOf(pipe(source, Result.recoverUnless(() => false, () => Result.make.err("offline")))).toEqualTypeOf<
		Result<"bad" | "offline", number>
	>();
	expectTypeOf(pipe(source, Result.chain(() => Result.make.err("offline")))).toEqualTypeOf<
		Result<"bad" | "offline", never>
	>();
	expectTypeOf(Result.from.Maybe(() => "missing")(Maybe.make.none())).toEqualTypeOf<Result<"missing", never>>();
});

test("assign: a key that can collide with the piped accumulator is rejected", () => {
	const base: Result<never, { name: string; }> = constTruthyBool()
		? Result.make.ok({ name: "Joe" })
		: Result.make.ok({ name: "Ada" });
	const dynamicKey = String("name");
	const choiceKey = constTruthyBool() ? "name" : "visits";

	// @ts-expect-error — a key chosen at runtime may equal an existing field
	pipe(base, Result.assign(dynamicKey, () => Result.make.ok(1)));
	// @ts-expect-error — one alternative of the choice already exists
	pipe(base, Result.assign(choiceKey, () => Result.make.ok(1)));
	// @ts-expect-error — a stringified numeric key matches the numeric field
	pipe(Result.make.ok({ 1: "one" }), Result.assign("1", () => Result.make.ok(1)));

	const allowed = pipe(base, Result.assign("visits", () => Result.make.ok(1)));

	expectTypeOf(allowed).toEqualTypeOf<Result<never, { name: string; } & { visits: number; }>>();
});

test("assign: an uncontextualized dynamic key does not promise existing fields", () => {
	const base: Result<never, { name: string; }> = constTruthyBool()
		? Result.make.ok({ name: "Joe" })
		: Result.make.ok({ name: "Ada" });
	const assigned = Result.assign(String("name"), () => Result.make.ok(1))(base);

	expectTypeOf(assigned).toEqualTypeOf<Result<never, object & Partial<Record<string, number>>>>();

	if (assigned.kind === "Ok") {
		// @ts-expect-error — the assignment may have replaced the field
		assigned.value.name.toUpperCase();
	}
});

test("assignTo: an Err input contributes no unknown payload after recovery", () => {
	const recovered = pipe(
		Result.make.err("e"),
		Result.assignTo("id"),
		Result.recover(() => Result.make.ok({ id: 1 })),
		Result.map((r) => r.id.toFixed()),
	);

	expectTypeOf(recovered).toEqualTypeOf<Result<never, string>>();
});

test("match: mixed sync and async handlers widen to the union of their returns", () => {
	const result: Result<string, number> = constTruthyBool() ? Result.make.ok(1) : Result.make.err("e");
	const mixed = pipe(
		result,
		Result.match({ ok: async (value: number) => await Promise.resolve(value * 2), err: () => 0 }),
	);

	expectTypeOf(mixed).toEqualTypeOf<Promise<number> | number>();
});

test("match: a choice between an Ok-only and an Err-only input reaches both handlers", () => {
	const choice: Result<never, number> | Result<string, never> = constTruthyBool()
		? Result.make.ok(1)
		: Result.make.err("e");
	const matched = pipe(choice, Result.match({ ok: (value) => value + 1, err: (error) => error.length }));

	expectTypeOf(matched).toEqualTypeOf<number>();
});

test("chain: a callback choosing between unrelated payloads keeps both", () => {
	const flag = constTruthyBool();
	const payload = pipe(
		Result.make.ok(1),
		Result.chain(() => (flag ? Result.make.ok({ path: "/a" }) : Result.make.ok({ href: "/b" }))),
	);

	expectTypeOf(payload).toEqualTypeOf<Result<never, { path: string; } | { href: string; }>>();

	const errors = pipe(
		Result.make.ok(1),
		Result.chain(() => (flag ? Result.make.err({ code: 1 }) : Result.make.err({ code: 2 }))),
	);
	if (errors.kind === "Err") {
		expectTypeOf(errors.error).toMatchTypeOf<{ readonly code: number; }>();
	}
});

test("struct: dynamic dictionary keys stay optional", () => {
	const fields: Record<string, Result<string, number>> = { x: Result.make.ok(1) };
	const struct = Result.struct(fields);

	if (struct.kind === "Ok") {
		expectTypeOf(struct.value.x).toEqualTypeOf<number | undefined>();

		// @ts-expect-error — an unproven dictionary key is not a number
		struct.value.missing.toFixed();
	}
});

test("map & chain: a choice between variant-only Results reaches every branch channel", () => {
	const choice: Result<never, number> | Result<string, never> = constTruthyBool()
		? Result.make.ok(1)
		: Result.make.err("e");
	const mapped = pipe(choice, Result.map((value) => value + 1));

	expectTypeOf(mapped).toEqualTypeOf<Result<string, number>>();

	const chained = pipe(choice, Result.chain((value) => Result.make.ok(value + 1)));

	expectTypeOf(chained).toEqualTypeOf<Result<string, number>>();

	const mapMixed = (input: Result<never, number> | Result<"bad", string>) => pipe(input, Result.map((value) => value));
	const mappedMixed = mapMixed(constTruthyBool() ? Result.make.ok(1) : Result.make.err("bad"));

	expectTypeOf(mappedMixed).toEqualTypeOf<Result<"bad", string | number>>();
});

test("map & chain: a single-branch input infers the callback input from the piped Result", () => {
	const result: Result<"err", number> = constTruthyBool() ? Result.make.ok(1) : Result.make.err("err");
	const mapped = pipe(result, Result.map((value) => value.toString()));

	expectTypeOf(mapped).toEqualTypeOf<Result<"err", string>>();

	const chained = pipe(result, Result.chain((value) => Result.make.ok(value.toString())));

	expectTypeOf(chained).toEqualTypeOf<Result<"err", string>>();
});

test("map & chain: a standalone annotated mapper keeps its precise input", () => {
	const double = Result.map((value: number) => value + 1);
	const mapped = double(Result.make.ok(1));

	expectTypeOf(mapped).toEqualTypeOf<Result<never, number>>();

	// @ts-expect-error — the mapper rejects an unrelated payload
	double(Result.make.ok("x"));

	const next = Result.chain((value: number) => Result.make.ok(value + 1));
	const chained = next(Result.make.ok(1));

	expectTypeOf(chained).toEqualTypeOf<Result<never, number>>();

	// @ts-expect-error — the mapper rejects an unrelated payload
	next(Result.make.ok("x"));
});

test("map & chain: explicit type arguments still resolve", () => {
	const mapped = Result.map<number, string>((value) => value.toString())(Result.make.ok(1));

	expectTypeOf(mapped).toEqualTypeOf<Result<never, string>>();

	const chained = Result.chain<number, Result<"bad", string>>((value) => Result.make.ok(value.toString()))(
		Result.make.ok(1),
	);

	expectTypeOf(chained).toEqualTypeOf<Result<"bad", string>>();
});

test("map & chain: reject a contradicting callback annotation in a pipeline", () => {
	const result: Result<string, number> = constTruthyBool() ? Result.make.ok(42) : Result.make.err("err");

	// @ts-expect-error — the callback must accept the piped value channel
	pipe(result, Result.map((value: string) => value.toUpperCase()));
	// @ts-expect-error — a freshly constructed Ok still carries the value channel
	pipe(Result.make.ok(5), Result.map((value: string) => value.toUpperCase()));
	// @ts-expect-error — the chain callback must accept the piped value channel
	pipe(result, Result.chain((value: string) => Result.make.ok(value.toUpperCase())));

	expectTypeOf(Result.map((value: number) => value + 1)(Result.make.ok(1))).toEqualTypeOf<Result<never, number>>();
});

test("matchValue & match: preserve handler object-literal discriminants", () => {
	const result: Result<string, number> = constTruthyBool() ? Result.make.ok(1) : Result.make.err("bad");

	const direct = Result.matchValue(result, {
		ok: (value) => ({ kind: "ready", value }),
		err: (error) => ({ kind: "failed", error }),
	});

	expectTypeOf(direct).toEqualTypeOf<
		{ readonly kind: "ready"; readonly value: number; } | { readonly kind: "failed"; readonly error: string; }
	>();

	const piped = pipe(
		result,
		Result.match({ ok: (value) => ({ kind: "ready", value }), err: (error) => ({ kind: "failed", error }) }),
	);

	expectTypeOf(piped).toEqualTypeOf<
		{ readonly kind: "ready"; readonly value: number; } | { readonly kind: "failed"; readonly error: string; }
	>();
});

test("matchValue: ignores metadata fields on a pre-declared handler bundle", () => {
	const result: Result<string, number> = constTruthyBool() ? Result.make.ok(1) : Result.make.err("bad");
	const handlers = { ok: (value: number) => value, err: (error: string) => error, label: "result" };

	const out = Result.matchValue(result, handlers);

	expectTypeOf(out).toEqualTypeOf<number | string>();
});

test("matchValue: a single-variant input types the absent handler channel as never", () => {
	const out = Result.matchValue(Result.make.ok<{ name: string; }>({ name: "Ada" }), {
		ok: (user) => user.name,
		err: (error) => {
			expectTypeOf(error).toBeNever();

			return "missing";
		},
	});

	expectTypeOf(out).toEqualTypeOf<string>();
});

test("sequence, apply, tap and tapError default absent channels to never", () => {
	expectTypeOf(Result.sequence.Maybe(Result.make.ok(Maybe.make.some(42)))).toEqualTypeOf<Maybe<Result<never, number>>>();
	expectTypeOf(Result.sequence.Maybe(Result.make.err("boom"))).toEqualTypeOf<Maybe<Result<"boom", never>>>();
	expectTypeOf(Result.apply(Result.make.ok(5))(Result.make.err("boom"))).toEqualTypeOf<Result<"boom", never>>();

	const tapped = pipe(
		Result.make.err("boom"),
		Result.tap((value) => {
			expectTypeOf(value).toBeNever();
		}),
	);

	expectTypeOf(tapped).toEqualTypeOf<Result<"boom", never>>();

	const tappedError = pipe(
		Result.make.ok(5),
		Result.tapError((error) => {
			expectTypeOf(error).toBeNever();
		}),
	);

	expectTypeOf(tappedError).toEqualTypeOf<Result<never, number>>();
});

test("map, chain, tap and tapError: a hoisted zero-argument callback keeps the source error channel", () => {
	const source: Result<"offline", number> = constTruthyBool() ? Result.make.ok(1) : Result.make.err("offline");

	const redacted = Result.map(() => "redacted");

	expectTypeOf(redacted(source)).toEqualTypeOf<Result<"offline", string>>();

	const accepted = Result.chain(() => Result.make.ok(true));

	expectTypeOf(accepted(source)).toEqualTypeOf<Result<"offline", boolean>>();

	const tapHoisted = Result.tap(() => {});

	expectTypeOf(tapHoisted(source)).toEqualTypeOf<Result<"offline", number>>();

	const tapErrorHoisted = Result.tapError(() => {});

	expectTypeOf(tapErrorHoisted(source)).toEqualTypeOf<Result<"offline", number>>();
});

test("chain: a generic wrapper keeps both error channels and generic callbacks resolve", () => {
	type AppError = "NOT_FOUND" | "UNAUTHORIZED";
	type User = { readonly name: string; };
	const source: Result<AppError, User> = constTruthyBool()
		? Result.make.ok({ name: "Ada" })
		: Result.make.err("NOT_FOUND");

	function chainWrap<E, A, B, E2>(result: Result<E, A>, next: (a: A) => Result<E2, B>) {
		return pipe(result, Result.chain(next));
	}

	const readName = (user: User): Result<"INVALID_NAME", string> => Result.make.ok(user.name);
	const wrapped = chainWrap(source, readName);

	expectTypeOf(wrapped).toEqualTypeOf<Result<AppError | "INVALID_NAME", string>>();

	const parseName = <X extends User>(user: X) => Result.make.ok(user.name);
	const piped = pipe(source, Result.chain(parseName));

	expectTypeOf(piped).toEqualTypeOf<Result<AppError, string>>();

	const step = Result.chain(parseName);

	expectTypeOf(step(source)).toEqualTypeOf<Result<AppError, string>>();
	expectTypeOf(pipe(source, step)).toEqualTypeOf<Result<AppError, string>>();

	const offline = <X>(_value: X): Result<"OFFLINE", string> => Result.make.err("OFFLINE");
	const failed = pipe(source, Result.chain(offline));

	expectTypeOf(failed).toEqualTypeOf<Result<AppError | "OFFLINE", string>>();

	function chainWrapPolymorphic<E, A, B, E2>(result: Result<E, A>, next: <X extends A>(a: X) => Result<E2, B>) {
		return pipe(result, Result.chain(next));
	}

	expectTypeOf(chainWrapPolymorphic(source, offline)).toEqualTypeOf<Result<AppError | "OFFLINE", string>>();
});

test("matchValue: a frozen readonly tuple handler return is widened to a mutable array", () => {
	const frozen = Object.freeze(["draft"] as const);
	const source: Result<"offline", number> = constTruthyBool() ? Result.make.ok(1) : Result.make.err("offline");
	const out = Result.matchValue(source, { ok: () => frozen, err: () => frozen });

	expectTypeOf(out).toEqualTypeOf<string[]>();
});

test("match: annotated standalone cases infer channels and each return", () => {
	const result: Result<string, number> = constTruthyBool() ? Result.make.ok(1) : Result.make.err("err");

	const tagged = Result.match({
		ok: (value: number) => ({ kind: "ok", value }),
		err: (error: string) => ({ kind: "err", error }),
	})(result);

	expectTypeOf(tagged).toEqualTypeOf<
		{ readonly kind: "ok"; readonly value: number; } | { readonly kind: "err"; readonly error: string; }
	>();

	const label = Result.match({ ok: (value: number) => `id: ${value}`, err: (error: string) => error })(result);

	expectTypeOf(label).toEqualTypeOf<string>();

	const standalone = Result.match({ ok: () => "ok", err: () => "err" });

	expectTypeOf(standalone(result)).toEqualTypeOf<string>();

	const piped = pipe(result, Result.match({ ok: (value: number) => `id: ${value}`, err: (error: string) => error }));

	expectTypeOf(piped).toEqualTypeOf<string>();

	const explicit = Result.match<string, number, string>({ ok: (value) => `id: ${value}`, err: (error) => error });

	expectTypeOf(explicit).toEqualTypeOf<(result: Result<string, number>) => string>();
});

test("match: shared-return overload normalises the handler return", () => {
	const literal = Result.match<string, number, "ok" | "err">({ ok: () => "ok", err: () => "err" });

	expectTypeOf(literal).toEqualTypeOf<(result: Result<string, number>) => string>();

	const tagged = Result.match<string, number, { kind: "ok"; value: number; } | { kind: "err"; error: string; }>({
		ok: (value) => ({ kind: "ok", value }),
		err: (error) => ({ kind: "err", error }),
	});

	expectTypeOf(tagged).toEqualTypeOf<
		(result: Result<string, number>) => { kind: "ok"; value: number; } | { kind: "err"; error: string; }
	>();

	const explicit = Result.match<string, number, string>({ ok: (value) => `id: ${value}`, err: (error) => error });

	expectTypeOf(explicit).toEqualTypeOf<(result: Result<string, number>) => string>();
});

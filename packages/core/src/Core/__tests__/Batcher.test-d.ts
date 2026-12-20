import { constTruthyBool } from "#test-utils";
import { expectTypeOf, test } from "vitest";
import { pipe } from "../../Composition/pipe.ts";
import { Duration } from "../../Types/Duration.ts";
import type { Aborted } from "../Aborted.ts";
import { Batcher } from "../Batcher.ts";
import { Deferred } from "../Deferred.ts";
import { Maybe } from "../Maybe.ts";
import { Result } from "../Result.ts";
import { Task } from "../Task.ts";

test("load: adds cancellation only when a signal is passed", () => {
	type FetchError = { readonly kind: "FetchError"; };
	const batcher = Batcher.make((_keys: readonly string[]): Task.Result<FetchError, ReadonlyMap<string, number>> =>
		Task.Result.make.err({ kind: "FetchError" })
	);
	const { signal } = new AbortController();

	expectTypeOf(batcher.load("key")).toEqualTypeOf<Deferred<Batcher.Outcome<FetchError, number, string>>>();
	expectTypeOf(batcher.loadMany(["key"])).toEqualTypeOf<
		Deferred<readonly Batcher.Outcome<FetchError, number, string>[]>
	>();
	expectTypeOf(batcher.load("key", signal)).toEqualTypeOf<
		Deferred<Batcher.Outcome<FetchError | Aborted, number, string>>
	>();
	expectTypeOf(batcher.loadMany(["key"], signal)).toEqualTypeOf<
		Deferred<readonly Batcher.Outcome<FetchError | Aborted, number, string>[]>
	>();
});

test("make: infers Batcher instance types correctly", () => {
	type Key = string;
	type User = { readonly id: string; readonly name: string; };

	const batcher = Batcher.make((_keys: readonly Key[]) => () => {
		const map: ReadonlyMap<Key, User> = new Map<Key, User>();
		return Task.Result.make.ok(map)();
	}, { maxBatchSize: 100, window: Duration.milliseconds(10) });

	expectTypeOf(batcher).toEqualTypeOf<Batcher<Key, never, User>>();

	const loadDeferred = batcher.load("u_1");

	expectTypeOf(loadDeferred).toEqualTypeOf<Deferred<Batcher.Outcome<never, User, Key>>>();

	const loadManyDeferred = batcher.loadMany(["u_1", "u_2"]);

	expectTypeOf(loadManyDeferred).toEqualTypeOf<Deferred<readonly Batcher.Outcome<never, User, Key>[]>>();

	const loadWithSignal = batcher.load("u_1", new AbortController().signal);

	expectTypeOf(loadWithSignal).toEqualTypeOf<Deferred<Batcher.Outcome<Aborted, User, Key>>>();

	const flushDeferred = batcher.flush();

	expectTypeOf(flushDeferred).toEqualTypeOf<Deferred<void>>();

	// @ts-expect-error — fetch is required
	Batcher.make();

	// @ts-expect-error — fetch must return Task.Result of ReadonlyMap
	Batcher.make((keys: readonly string[]) => () => Task.make(keys)());
});

test("make: infers serializer keys and error and value types from the fetch function", () => {
	type ProductKey = { readonly shopId: string; readonly productId: string; };
	type Product = { readonly name: string; };
	type FetchError = { readonly reason: "unavailable"; };
	const fetchProducts = (_keys: readonly ProductKey[]): Task.Result<FetchError, ReadonlyMap<ProductKey, Product>> =>
		Task.Result.make.err({ reason: "unavailable" });
	const products = Batcher.make(fetchProducts, { keyBy: (key) => `${key.shopId}:${key.productId}` });

	expectTypeOf(products).toEqualTypeOf<Batcher<ProductKey, FetchError, Product>>();
	expectTypeOf(products.load({ shopId: "north", productId: "book" })).toEqualTypeOf<
		Deferred<Batcher.Outcome<FetchError, Product, ProductKey>>
	>();
	expectTypeOf(products.load({ shopId: "north", productId: "book" }, new AbortController().signal)).toEqualTypeOf<
		Deferred<Batcher.Outcome<FetchError | Aborted, Product, ProductKey>>
	>();
});

test("Outcome: discriminated union narrowing and variant structures", () => {
	type CustomErr = { readonly status: 500; };
	type Outcome = Batcher.Outcome<CustomErr, number, string>;
	const customErr: CustomErr = { status: 500 };

	const outcome: Outcome = constTruthyBool()
		? Batcher.Outcome.make.ok(42)
		: constTruthyBool()
		? Batcher.Outcome.make.missing("k1")
		: Batcher.Outcome.make.err(customErr);

	if (Batcher.Outcome.is.ok(outcome)) {
		expectTypeOf(outcome).toEqualTypeOf<Batcher.Ok<number>>();
		expectTypeOf(outcome.value).toEqualTypeOf<number>();
	} else if (Batcher.Outcome.is.missing(outcome)) {
		expectTypeOf(outcome).toEqualTypeOf<Batcher.Missing<string>>();
		expectTypeOf(outcome.key).toEqualTypeOf<string>();
	} else if (Batcher.Outcome.is.err(outcome)) {
		expectTypeOf(outcome).toEqualTypeOf<Batcher.Err<CustomErr>>();
		expectTypeOf(outcome.error).toEqualTypeOf<CustomErr>();
	}
});

test("Outcome.match: infers return type across all branches", () => {
	const outcome = constTruthyBool()
		? Batcher.Outcome.make.ok(42)
		: constTruthyBool()
		? Batcher.Outcome.make.missing("k1")
		: Batcher.Outcome.make.err("e");

	const res = pipe(
		outcome,
		Batcher.Outcome.match({ ok: (n) => `num:${n}`, missing: (k) => `missing:${k}`, err: (e) => `err:${e}` }),
	);

	expectTypeOf(res).toEqualTypeOf<string>();

	// @ts-expect-error — missing branch handler is required
	Batcher.Outcome.match({ ok: (n: number) => n, err: () => 0 })(outcome);
});

test("Outcome.to: converters preserve types and widening", () => {
	type CustomErr = { readonly kind: "Db"; };
	type CustomMissing = { readonly kind: "NotFound"; readonly key: string; };
	const customErr: CustomErr = { kind: "Db" };
	const outcome: Batcher.Outcome<CustomErr, string, string> = constTruthyBool()
		? Batcher.Outcome.make.ok("hello")
		: constTruthyBool()
		? Batcher.Outcome.make.missing("k")
		: Batcher.Outcome.make.err(customErr);

	// to.Result
	const asResult = pipe(outcome, Batcher.Outcome.to.Result((key): CustomMissing => ({ kind: "NotFound", key })));

	expectTypeOf(asResult).toEqualTypeOf<Result<CustomErr | CustomMissing, string>>();

	// to.Maybe
	const asMaybe = pipe(outcome, Batcher.Outcome.to.Maybe);

	expectTypeOf(asMaybe).toEqualTypeOf<Maybe<string>>();

	// to.nullable
	const asNullable = pipe(outcome, Batcher.Outcome.to.nullable);

	expectTypeOf(asNullable).toEqualTypeOf<string | null>();
});

test("Outcome.map, mapError, and getOrElse: combinator type transformations", () => {
	type CustomErr = { readonly status: 500; };
	const customErr: CustomErr = { status: 500 };
	const outcome: Batcher.Outcome<CustomErr, number, string> = constTruthyBool()
		? Batcher.Outcome.make.ok(42)
		: constTruthyBool()
		? Batcher.Outcome.make.missing("k")
		: Batcher.Outcome.make.err(customErr);

	const mapped = pipe(outcome, Batcher.Outcome.map((n) => `num:${n}`));

	expectTypeOf(mapped).toEqualTypeOf<Batcher.Outcome<CustomErr, string, string>>();

	const mappedErr = pipe(outcome, Batcher.Outcome.mapError((e) => ({ code: e.status })));

	expectTypeOf(mappedErr).toEqualTypeOf<Batcher.Outcome<{ code: 500; }, number, string>>();

	const unwrapped = pipe(outcome, Batcher.Outcome.getOrElse(() => 0));

	expectTypeOf(unwrapped).toEqualTypeOf<number>();

	const widened = pipe(outcome, Batcher.Outcome.getOrElse(() => null));

	expectTypeOf(widened).toEqualTypeOf<number | null>();
});

test("Outcome.matchValue: infers value, key, and error channels", () => {
	const outcome = constTruthyBool()
		? Batcher.Outcome.make.ok(42)
		: constTruthyBool()
		? Batcher.Outcome.make.missing("k1")
		: Batcher.Outcome.make.err("ERR_A");

	const unified = Batcher.Outcome.matchValue(outcome, {
		ok: (value) => {
			expectTypeOf(value).toEqualTypeOf<number>();

			return `ok:${value}`;
		},
		missing: (key) => {
			expectTypeOf(key).toEqualTypeOf<string>();

			return `missing:${key}`;
		},
		err: (error) => {
			expectTypeOf(error).toEqualTypeOf<"ERR_A">();

			return `err:${error}`;
		},
	});

	expectTypeOf(unified).toEqualTypeOf<string>();
});

test("Outcome.matchValue: unifies distinct handler returns into one type", () => {
	const outcome = constTruthyBool()
		? Batcher.Outcome.make.ok(42)
		: constTruthyBool()
		? Batcher.Outcome.make.missing("k1")
		: Batcher.Outcome.make.err("ERR_A");

	const code = Batcher.Outcome.matchValue(outcome, {
		ok: (value) => value,
		missing: (key) => key.length,
		err: (error) => error.length,
	});

	expectTypeOf(code).toEqualTypeOf<number>();
});

test("Outcome.match: pipe form unifies disjoint handler returns when one handler annotates the union", () => {
	const outcome = constTruthyBool()
		? Batcher.Outcome.make.ok(42)
		: constTruthyBool()
		? Batcher.Outcome.make.missing("k1")
		: Batcher.Outcome.make.err("ERR_A");

	const payload = pipe(
		outcome,
		Batcher.Outcome.match({
			ok: (value): number | string | "ERR_A" => value,
			missing: (key) => key,
			err: (error) => error,
		}),
	);

	expectTypeOf(payload).toEqualTypeOf<number | string | "ERR_A">();
});

test("Outcome.matchValue: negative — requires every handler", () => {
	const outcome = constTruthyBool()
		? Batcher.Outcome.make.ok(42)
		: constTruthyBool()
		? Batcher.Outcome.make.missing("k1")
		: Batcher.Outcome.make.err("ERR_A");

	// @ts-expect-error Missing 'missing' handler in matchValue cases
	expectTypeOf(Batcher.Outcome.matchValue(outcome, { ok: () => 0, err: () => 0 })).toBeNumber();
});

test("Outcome.matchValue: auto-unifies disjoint handler returns into their union", () => {
	const outcome = constTruthyBool()
		? Batcher.Outcome.make.ok(42)
		: constTruthyBool()
		? Batcher.Outcome.make.missing("k1")
		: Batcher.Outcome.make.err("ERR_A");

	const out = Batcher.Outcome.matchValue(outcome, { ok: (v) => v, missing: (k) => k, err: (e) => e });

	expectTypeOf(out).toEqualTypeOf<number | string | "ERR_A">();
});

test("Outcome.make: exposes the chosen payload without a guard", () => {
	expectTypeOf(Batcher.Outcome.make.ok(3).value).toEqualTypeOf<number>();
	expectTypeOf(Batcher.Outcome.make.err("offline").error).toEqualTypeOf<"offline">();
	expectTypeOf(Batcher.Outcome.make.missing("id").key).toEqualTypeOf<string>();
});

test("Outcome.match: related handler returns unify to the wider type", () => {
	const outcome = constTruthyBool()
		? Batcher.Outcome.make.ok(1)
		: constTruthyBool()
		? Batcher.Outcome.make.missing("k")
		: Batcher.Outcome.make.err("warn");

	const out = pipe(outcome, Batcher.Outcome.match({ ok: (value) => [value], missing: () => [], err: () => [] }));

	expectTypeOf(out).toEqualTypeOf<number[]>();
});

test("Outcome.match: unrelated handler returns widen to their union", () => {
	const outcome = constTruthyBool()
		? Batcher.Outcome.make.ok(1)
		: constTruthyBool()
		? Batcher.Outcome.make.missing("k")
		: Batcher.Outcome.make.err("warn");

	const out = pipe(
		outcome,
		Batcher.Outcome.match({
			ok: async (value) => await Promise.resolve(value * 2),
			missing: (key) => key.length,
			err: () => "failed",
		}),
	);

	expectTypeOf(out).toEqualTypeOf<Promise<number> | number | string>();
});

test("Outcome.match: a choice between variant-only inputs reaches the matching handlers", () => {
	const choice: Batcher.Outcome<never, number, never> | Batcher.Outcome<string, never, never> = constTruthyBool()
		? Batcher.Outcome.make.ok(1)
		: Batcher.Outcome.make.err("warn");

	const out = pipe(
		choice,
		Batcher.Outcome.match({
			ok: (value) => {
				expectTypeOf(value).toEqualTypeOf<number>();

				return value + 1;
			},
			missing: (key) => {
				expectTypeOf(key).toEqualTypeOf<never>();

				return 0;
			},
			err: (error) => {
				expectTypeOf(error).toEqualTypeOf<string>();

				return error.length;
			},
		}),
	);

	expectTypeOf(out).toEqualTypeOf<number>();
});

test("Outcome.match: a generic handler keeps its inferred payload type", () => {
	const identity = <T>(value: T): T => value;
	const outcome = constTruthyBool()
		? Batcher.Outcome.make.ok(1)
		: constTruthyBool()
		? Batcher.Outcome.make.missing("k")
		: Batcher.Outcome.make.err("warn");

	const out = pipe(outcome, Batcher.Outcome.match({ ok: identity, missing: () => 0, err: () => 0 }));

	expectTypeOf(out).toEqualTypeOf<number>();
});

test("Outcome.match: explicit type arguments resolve on the shared-return overload", () => {
	const mapper = Batcher.Outcome.match<string, number, boolean, string>({
		ok: (value) => `ok: ${value}`,
		missing: (key) => `missing: ${key}`,
		err: (error) => `err: ${error}`,
	});

	expectTypeOf(mapper).toEqualTypeOf<(outcome: Batcher.Outcome<string, number, boolean>) => string>();
});

test("match: shared-return overload normalises the handler return", () => {
	const literal = Batcher.Outcome.match<string, number, boolean, "ok" | "missing" | "err">({
		ok: () => "ok",
		missing: () => "missing",
		err: () => "err",
	});

	expectTypeOf(literal).toEqualTypeOf<(outcome: Batcher.Outcome<string, number, boolean>) => string>();

	const tagged = Batcher.Outcome.match<
		string,
		number,
		boolean,
		{ kind: "ok"; value: number; } | { kind: "missing"; key: boolean; } | { kind: "err"; error: string; }
	>({
		ok: (value) => ({ kind: "ok", value }),
		missing: (key) => ({ kind: "missing", key }),
		err: (error) => ({ kind: "err", error }),
	});

	expectTypeOf(tagged).toEqualTypeOf<
		(
			outcome: Batcher.Outcome<string, number, boolean>,
		) => { kind: "ok"; value: number; } | { kind: "missing"; key: boolean; } | { kind: "err"; error: string; }
	>();

	const explicit = Batcher.Outcome.match<string, number, boolean, string>({
		ok: (value) => `ok: ${value}`,
		missing: (key) => `missing: ${key}`,
		err: (error) => `err: ${error}`,
	});

	expectTypeOf(explicit).toEqualTypeOf<(outcome: Batcher.Outcome<string, number, boolean>) => string>();
});

test("Outcome.match: a standalone annotated mapper keeps its precise input type", () => {
	const mapper = Batcher.Outcome.match({
		ok: (value: number) => `ok: ${value}`,
		missing: (key: boolean) => `missing: ${key}`,
		err: (error: string) => `err: ${error}`,
	});

	expectTypeOf(mapper).toEqualTypeOf<(outcome: Batcher.Outcome<string, number, boolean>) => string>();

	// @ts-expect-error - the mapper accepts only Batcher.Outcome<string, number, boolean>
	mapper(Batcher.Outcome.make.ok("wrong"));
});

test("Outcome.match: a cases object missing a handler is rejected", () => {
	// @ts-expect-error - the 'err' handler is required
	Batcher.Outcome.match({ ok: (value: number) => value, missing: (key: string) => key.length });

	expectTypeOf(
		Batcher.Outcome.match({
			ok: (value: number) => value,
			missing: (key: string) => key.length,
			err: (error: string) => error.length,
		}),
	).toBeFunction();
});

test("Outcome.match and matchValue: preserve handler object-literal discriminants and branch fields", () => {
	const outcome: Batcher.Outcome<string, number, string> = constTruthyBool()
		? Batcher.Outcome.make.ok(1)
		: constTruthyBool()
		? Batcher.Outcome.make.missing("k1")
		: Batcher.Outcome.make.err("bad");

	const matched = pipe(
		outcome,
		Batcher.Outcome.match({
			ok: (value) => ({ kind: "ready", v: value }),
			missing: () => ({ kind: "missing" }),
			err: () => ({ kind: "failed" }),
		}),
	);

	expectTypeOf(matched).toEqualTypeOf<
		{ readonly kind: "ready"; readonly v: number; } | { readonly kind: "missing"; } | { readonly kind: "failed"; }
	>();

	const direct = Batcher.Outcome.matchValue(outcome, {
		ok: (value) => ({ kind: "ready", v: value }),
		missing: () => ({ kind: "missing" }),
		err: () => ({ kind: "failed" }),
	});

	expectTypeOf(direct).toEqualTypeOf<
		{ readonly kind: "ready"; readonly v: number; } | { readonly kind: "missing"; } | { readonly kind: "failed"; }
	>();

	if (matched.kind === "ready") {
		expectTypeOf(matched.v).toEqualTypeOf<number>();
	} else if (matched.kind === "missing") {
		expectTypeOf(matched.kind).toEqualTypeOf<"missing">();
	}

	if (direct.kind === "ready") {
		expectTypeOf(direct.v).toEqualTypeOf<number>();
	} else if (direct.kind === "failed") {
		expectTypeOf(direct.kind).toEqualTypeOf<"failed">();
	}
});

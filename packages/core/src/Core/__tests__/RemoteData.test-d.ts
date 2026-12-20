import { constTruthyBool } from "#test-utils";
import { expectTypeOf, test } from "vitest";
import { pipe } from "../../Composition/pipe.ts";
import type { Maybe } from "../Maybe.ts";
import type { Op } from "../Op.ts";
import { RemoteData } from "../RemoteData.ts";
import { Result } from "../Result.ts";

test("make: infers precise variant types for all lifecycle states", () => {
	const notAsked = RemoteData.make.notAsked();

	expectTypeOf(notAsked).toEqualTypeOf<RemoteData.NotAsked>();

	const loading = RemoteData.make.loading();

	expectTypeOf(loading).toEqualTypeOf<RemoteData.Loading>();

	const failure = RemoteData.make.failure("network error");

	expectTypeOf(failure).toEqualTypeOf<RemoteData.Failure<"network error">>();
	expectTypeOf(failure.error).toEqualTypeOf<"network error">();

	const success = RemoteData.make.success(42);

	expectTypeOf(success).toEqualTypeOf<RemoteData.Success<number>>();
	expectTypeOf(success.value).toEqualTypeOf<number>();
});

test("is guards: narrows RemoteData to individual variant subtypes", () => {
	const naturalUnion: RemoteData<string, number> = constTruthyBool()
		? RemoteData.make.success(42)
		: constTruthyBool()
		? RemoteData.make.failure("err")
		: constTruthyBool()
		? RemoteData.make.loading()
		: RemoteData.make.notAsked();

	if (RemoteData.is.success(naturalUnion)) {
		expectTypeOf(naturalUnion).toEqualTypeOf<RemoteData.Success<number>>();
		expectTypeOf(naturalUnion.value).toEqualTypeOf<number>();
	} else if (RemoteData.is.failure(naturalUnion)) {
		expectTypeOf(naturalUnion).toEqualTypeOf<RemoteData.Failure<string>>();
		expectTypeOf(naturalUnion.error).toEqualTypeOf<string>();
	} else if (RemoteData.is.loading(naturalUnion)) {
		expectTypeOf(naturalUnion).toEqualTypeOf<RemoteData.Loading>();
	} else {
		expectTypeOf(naturalUnion).toEqualTypeOf<RemoteData.NotAsked>();
	}
});

test("map & mapError: propagates channels and transforms target channel", () => {
	const naturalUnion: RemoteData<string, number> = constTruthyBool()
		? RemoteData.make.success(42)
		: RemoteData.make.failure("err");

	const mapped = pipe(naturalUnion, RemoteData.map((n) => n.toString()));

	expectTypeOf(mapped).toEqualTypeOf<RemoteData<string, string>>();

	const mappedErr = pipe(naturalUnion, RemoteData.mapError((s) => s.length));

	expectTypeOf(mappedErr).toEqualTypeOf<RemoteData<number, number>>();
});

test("chain: unifies error channels across computations", () => {
	const naturalUnion: RemoteData<string, number> = constTruthyBool()
		? RemoteData.make.success(42)
		: RemoteData.make.failure("err");

	const chained = pipe(
		naturalUnion,
		RemoteData.chain((n) => (n > 0 ? RemoteData.make.success(n.toString()) : RemoteData.make.failure(false))),
	);

	expectTypeOf(chained).toEqualTypeOf<RemoteData<string | false, string>>();
});

test("apply: applies wrapped function and combines error channels", () => {
	const rdFn: RemoteData<string, (n: number) => string> = constTruthyBool()
		? RemoteData.make.success((n: number) => n.toString())
		: RemoteData.make.failure("fn_err");

	const rdVal: RemoteData<number, number> = constTruthyBool()
		? RemoteData.make.success(42)
		: RemoteData.make.failure(404);

	const applied = pipe(rdFn, RemoteData.apply(rdVal));

	expectTypeOf(applied).toEqualTypeOf<RemoteData<string | number, string>>();
});

test("match: produces unified return type across all four branches", () => {
	const naturalUnion: RemoteData<string, number> = constTruthyBool()
		? RemoteData.make.success(42)
		: RemoteData.make.failure("err");

	const matched = pipe(
		naturalUnion,
		RemoteData.match({
			notAsked: () => "not_asked",
			loading: () => "loading",
			failure: (err) => `err: ${err}`,
			success: (val) => `val: ${val}`,
		}),
	);

	expectTypeOf(matched).toEqualTypeOf<string>();
});

test("getOrElse: widens return type with fallback default thunk", () => {
	const naturalUnion: RemoteData<string, number> = constTruthyBool()
		? RemoteData.make.success(42)
		: RemoteData.make.failure("err");

	const valSame = pipe(naturalUnion, RemoteData.getOrElse(() => 0));

	expectTypeOf(valSame).toEqualTypeOf<number>();

	const valWider = pipe(naturalUnion, RemoteData.getOrElse((): null => null));

	expectTypeOf(valWider).toEqualTypeOf<number | null>();
});

test("tap & tapError: preserves full RemoteData type and channels", () => {
	const naturalUnion: RemoteData<string, number> = constTruthyBool()
		? RemoteData.make.success(42)
		: RemoteData.make.failure("err");

	const tapped = pipe(naturalUnion, RemoteData.tap((_n) => {}));

	expectTypeOf(tapped).toEqualTypeOf<RemoteData<string, number>>();

	const tappedErr = pipe(naturalUnion, RemoteData.tapError((_e) => {}));

	expectTypeOf(tappedErr).toEqualTypeOf<RemoteData<string, number>>();
});

test("recover: infallible recovery does not collapse error channel to unknown", () => {
	const naturalUnion: RemoteData<string, number> = constTruthyBool()
		? RemoteData.make.success(42)
		: RemoteData.make.failure("err");

	const recoveredInfallible = pipe(naturalUnion, RemoteData.recover((_err) => RemoteData.make.success("fallback")));

	expectTypeOf(recoveredInfallible).toEqualTypeOf<RemoteData<never, number | string>>();

	const recoveredFallible = pipe(naturalUnion, RemoteData.recover((_err) => RemoteData.make.failure("custom_error")));

	expectTypeOf(recoveredFallible).toEqualTypeOf<RemoteData<"custom_error", number>>();
});

test("filter: refines success value and unifies error channels", () => {
	const naturalUnion: RemoteData<string, unknown> = constTruthyBool()
		? RemoteData.make.success("hello")
		: RemoteData.make.failure("fetch_err");

	const isString = (val: unknown): val is string => typeof val === "string";

	const refined = pipe(naturalUnion, RemoteData.filter(isString, () => 400));

	expectTypeOf(refined).toEqualTypeOf<RemoteData<string | 400, string>>();

	const filteredBool = pipe(naturalUnion, RemoteData.filter((val) => Boolean(val), () => false));

	expectTypeOf(filteredBool).toEqualTypeOf<RemoteData<string | false, unknown>>();
});

test("converters: to.Maybe, to.Result, from.Result, from.Maybe", () => {
	const naturalUnion: RemoteData<string, number> = constTruthyBool()
		? RemoteData.make.success(42)
		: RemoteData.make.failure("err");

	const asMaybe = pipe(naturalUnion, RemoteData.to.Maybe);

	expectTypeOf(asMaybe).toEqualTypeOf<Maybe<number>>();

	const asResult = pipe(naturalUnion, RemoteData.to.Result(() => 503));

	expectTypeOf(asResult).toEqualTypeOf<Result<string | 503, number>>();
});

test("negative: disallows missing match cases, invalid transforms, and cross-variant assignments", () => {
	const naturalUnion: RemoteData<string, number> = constTruthyBool()
		? RemoteData.make.success(42)
		: RemoteData.make.failure("err");

	// @ts-expect-error Missing 'notAsked' case
	expectTypeOf(RemoteData.match({ loading: () => 0, failure: (_e: string) => 0, success: (_n: number) => 0 }))
		.toBeFunction();

	// @ts-expect-error Missing 'loading' case
	expectTypeOf(RemoteData.match({ notAsked: () => 0, failure: (_e: string) => 0, success: (_n: number) => 0 }))
		.toBeFunction();

	// @ts-expect-error Missing 'failure' case
	expectTypeOf(RemoteData.match({ notAsked: () => 0, loading: () => 0, success: (_n: number) => 0 })).toBeFunction();

	// @ts-expect-error Missing 'success' case
	expectTypeOf(RemoteData.match({ notAsked: () => 0, loading: () => 0, failure: (_e: string) => 0 })).toBeFunction();

	// @ts-expect-error Map transform must be a function
	expectTypeOf(RemoteData.map(123)(naturalUnion)).toBeObject();

	// @ts-expect-error Chain transform must return RemoteData
	expectTypeOf(RemoteData.chain((n: number) => n * 2)(naturalUnion)).toBeObject();

	// @ts-expect-error NotAsked cannot be assigned to Success
	const _notAskedAsSuccess: RemoteData.Success<number> = RemoteData.make.notAsked();

	// @ts-expect-error Failure does not have .value property
	expectTypeOf(RemoteData.make.failure("err").value).toBeUndefined();

	// @ts-expect-error Success does not have .error property
	expectTypeOf(RemoteData.make.success(42).error).toBeUndefined();
});

test("converters: absent single-variant channels stay never", () => {
	expectTypeOf(RemoteData.to.Maybe(RemoteData.make.loading())).toEqualTypeOf<Maybe<never>>();
	expectTypeOf(RemoteData.from.Result(Result.make.err("failed"))).toEqualTypeOf<RemoteData<"failed", never>>();
});

test("from.OpState: carries the manager error and value channels", () => {
	const state: Op.State<string, number> = constTruthyBool()
		? { kind: "OpOk", value: 1 }
		: { kind: "OpErr", error: "failed" };

	expectTypeOf(RemoteData.from.OpState(state)).toEqualTypeOf<RemoteData<string, number>>();
});

test("from.OpState: maps a settled outcome to the corresponding UI state", () => {
	const state: Op.Outcome<string, number> = constTruthyBool()
		? { kind: "OpOk", value: 1 }
		: { kind: "OpErr", error: "failed" };

	expectTypeOf(pipe(state, RemoteData.from.OpState)).toEqualTypeOf<RemoteData<string, number>>();
});

test("from.OpState: rejects a value that is not an Op state", () => {
	// @ts-expect-error — RemoteData.from.OpState only accepts Op.Idle, Pending, Queued, Retrying, or an Op.Outcome
	expectTypeOf(RemoteData.from.OpState({ kind: "Loading" })).toBeNever();
});

test("struct: infers field values and error union from constructors", () => {
	const combined = RemoteData.struct({ name: RemoteData.make.success("Alice"), age: RemoteData.make.success(30) });

	expectTypeOf(combined).toEqualTypeOf<RemoteData<never, { name: string; age: number; }>>();
});

test("struct: unions field errors across a heterogeneous record", () => {
	type Dashboard = {
		readonly user: RemoteData<"unauthorized", { readonly id: string; }>;
		readonly alerts: RemoteData<"alerts down", readonly string[]>;
	};
	const dashboard: Dashboard = constTruthyBool()
		? { user: RemoteData.make.success({ id: "u_1" }), alerts: RemoteData.make.success(["cpu"]) }
		: { user: RemoteData.make.failure("unauthorized"), alerts: RemoteData.make.failure("alerts down") };

	expectTypeOf(RemoteData.struct(dashboard)).toEqualTypeOf<
		RemoteData<
			"unauthorized" | "alerts down",
			{ readonly user: { readonly id: string; }; readonly alerts: readonly string[]; }
		>
	>();
});

test("apply: a Failure argument keeps the wrapped function assignable in direct curried calls", () => {
	const double = (n: number) => n * 2;

	expectTypeOf(RemoteData.apply(RemoteData.make.failure("bad"))(RemoteData.make.success(double))).toEqualTypeOf<
		RemoteData<"bad", number>
	>();
});

test("struct: accepts interface-typed records of containers", () => {
	interface Dashboard {
		user: RemoteData<string, { id: string; }>;
		alerts: RemoteData<string, number>;
	}
	const dashboard: Dashboard = { user: RemoteData.make.success({ id: "u_1" }), alerts: RemoteData.make.success(2) };

	expectTypeOf(RemoteData.struct(dashboard)).toEqualTypeOf<
		RemoteData<string, { user: { id: string; }; alerts: number; }>
	>();
});

test("matchValue: keeps handler payload channels typed", () => {
	type Profile = { id: string; };
	type ApiError = { status: number; };
	const profile = { id: "u_1" };
	const apiError = { status: 503 };
	const naturalUnion = constTruthyBool() ? RemoteData.make.success(profile) : RemoteData.make.failure(apiError);

	const out = RemoteData.matchValue(naturalUnion, {
		notAsked: () => "not asked",
		loading: () => "loading",
		failure: (error) => {
			expectTypeOf(error).toEqualTypeOf<ApiError>();

			return `status: ${error.status}`;
		},
		success: (value) => {
			expectTypeOf(value).toEqualTypeOf<Profile>();

			return `user: ${value.id}`;
		},
	});

	expectTypeOf(out).toEqualTypeOf<string>();
});

test("matchValue: collapses same-type handler returns", () => {
	const naturalUnion = constTruthyBool() ? RemoteData.make.success("u_1") : RemoteData.make.failure(503);

	const label = RemoteData.matchValue(naturalUnion, {
		notAsked: () => "not asked",
		loading: () => "loading",
		failure: (error) => `status: ${error}`,
		success: (value) => `user: ${value}`,
	});

	expectTypeOf(label).toEqualTypeOf<string>();
});

test("match: pipe form unifies disjoint handler returns when one return is annotated", () => {
	type Profile = { id: string; };
	type ApiError = { status: number; };
	const profile = { id: "u_1" };
	const apiError = { status: 503 };
	const naturalUnion = constTruthyBool() ? RemoteData.make.success(profile) : RemoteData.make.failure(apiError);

	const out = pipe(
		naturalUnion,
		RemoteData.match({
			notAsked: (): Profile | ApiError | null => null,
			loading: () => null,
			failure: (error) => error,
			success: (value) => value,
		}),
	);

	expectTypeOf(out).toEqualTypeOf<Profile | ApiError | null>();
});

test("matchValue: widens unrelated handler returns to their union", () => {
	type Profile = { id: string; };
	type ApiError = { status: number; };
	const profile = { id: "u_1" };
	const apiError = { status: 503 };
	const naturalUnion = constTruthyBool() ? RemoteData.make.success(profile) : RemoteData.make.failure(apiError);

	const out = RemoteData.matchValue(naturalUnion, {
		notAsked: () => null,
		loading: () => null,
		failure: (error) => error,
		success: (value) => value,
	});

	expectTypeOf(out).toEqualTypeOf<Profile | ApiError | null>();
});

test("matchValue: unifies array results as a mutable array", () => {
	const tag = String("staff");
	const naturalUnion: RemoteData<string, { name: string; }> = constTruthyBool()
		? RemoteData.make.success({ name: tag })
		: RemoteData.make.failure("bad");

	const tags = RemoteData.matchValue(naturalUnion, {
		notAsked: () => [],
		loading: () => [],
		failure: () => [],
		success: (value) => [value.name],
	});
	tags.push("admin");
	const sendToApi = (_items: string[]): void => {};
	sendToApi(tags);

	expectTypeOf(tags).toEqualTypeOf<string[]>();
});

test("matchValue: widens nested handler arrays while preserving discriminants", () => {
	const profile = { name: "Alice" };
	const naturalUnion: RemoteData<string, { name: string; }> = constTruthyBool()
		? RemoteData.make.success(profile)
		: RemoteData.make.failure("bad");

	const view = RemoteData.matchValue(naturalUnion, {
		notAsked: () => ({ kind: "notAsked" }),
		loading: () => ({ kind: "loading" }),
		failure: (error) => ({ kind: "failure", error }),
		success: (value) => ({ kind: "success", tags: [value.name], meta: { state: "ready" } }),
	});

	expectTypeOf(view).toEqualTypeOf<
		| { readonly kind: "notAsked"; }
		| { readonly kind: "loading"; }
		| { readonly kind: "failure"; readonly error: string; }
		| { readonly kind: "success"; readonly tags: [string]; readonly meta: { readonly state: "ready"; }; }
	>();

	if (view.kind === "success") {
		view.tags.push("admin");

		expectTypeOf(view.meta.state).toEqualTypeOf<"ready">();
	}
});

test("match: curried pipe form infers payload channels from the piped data", () => {
	const naturalUnion = constTruthyBool() ? RemoteData.make.success("u_1") : RemoteData.make.failure(503);

	const label = pipe(
		naturalUnion,
		RemoteData.match({
			notAsked: () => "not asked",
			loading: () => "loading",
			failure: (error) => `status: ${error}`,
			success: (value) => `user: ${value}`,
		}),
	);

	expectTypeOf(label).toEqualTypeOf<string>();
});

test("negative: matchValue cases must be exhaustive", () => {
	const data = constTruthyBool() ? RemoteData.make.success("u_1") : RemoteData.make.failure(503);

	// @ts-expect-error Missing 'success' handler in matchValue cases
	expectTypeOf(RemoteData.matchValue(data, { notAsked: () => 0, loading: () => 0, failure: (e) => e })).toBeNumber();
});

test("struct: marks required fields that can be undefined as optional in the output", () => {
	const avatar: RemoteData<string, string> | undefined = constTruthyBool() ? RemoteData.make.success("url") : undefined;
	const structured = RemoteData.struct({ avatar, name: RemoteData.make.success("Alice") });

	expectTypeOf(structured).toEqualTypeOf<RemoteData<never, { avatar?: string | undefined; name: string; }>>();
});

test("struct: accepts generic record wrappers, wrapped length fields, and rejects arrays", () => {
	const generic = <T extends Record<string, RemoteData<string, number>>>(fields: T) => RemoteData.struct(fields);
	const a: RemoteData<string, number> = constTruthyBool() ? RemoteData.make.success(1) : RemoteData.make.failure("e");
	const b: RemoteData<string, number> = constTruthyBool() ? RemoteData.make.success(2) : RemoteData.make.failure("e");
	const wrapped = generic({ a, b });

	expectTypeOf(wrapped).toEqualTypeOf<RemoteData<string, { a: number; b: number; }>>();

	const withLength = RemoteData.struct({ length: RemoteData.make.success(1), name: RemoteData.make.success("x") });

	expectTypeOf(withLength).toEqualTypeOf<RemoteData<never, { length: number; name: string; }>>();

	// @ts-expect-error arrays are not records of remote data
	RemoteData.struct([RemoteData.make.success(1)]);
	// @ts-expect-error unwrapped fields are rejected
	RemoteData.struct({ a: "raw" });
});

test("struct: validates numeric keys and disjoint union branches", () => {
	const numeric = RemoteData.struct({ name: RemoteData.make.success("Alice"), 42: RemoteData.make.success(7) });

	expectTypeOf(numeric).toEqualTypeOf<RemoteData<never, { name: string; 42: number; }>>();

	type Disjoint = { readonly email: RemoteData<string, string>; } | { readonly age: RemoteData<string, number>; };
	const disjoint: Disjoint = constTruthyBool()
		? { email: RemoteData.make.success("a") }
		: { age: RemoteData.make.success(42) };
	const disjointResult = RemoteData.struct(disjoint);

	expectTypeOf(disjointResult).toEqualTypeOf<
		RemoteData<string, { readonly email: string; } | { readonly age: number; }>
	>();

	// @ts-expect-error numeric key must hold a RemoteData
	RemoteData.struct({ name: RemoteData.make.success("Alice"), 42: "raw" });
	// @ts-expect-error a union branch that is not a RemoteData record must be rejected
	RemoteData.struct(constTruthyBool() ? { email: RemoteData.make.success("a") } : { age: 42 } as const);
});

test("chain: failure-only handlers have no success payload", () => {
	expectTypeOf(pipe(RemoteData.make.success(1), RemoteData.chain(() => RemoteData.make.failure("offline"))))
		.toEqualTypeOf<RemoteData<"offline", never>>();
});

test("match: related handler returns unify to the wider type", () => {
	const state: RemoteData<string, number> = constTruthyBool()
		? RemoteData.make.success(1)
		: RemoteData.make.failure("warn");

	const out = pipe(
		state,
		RemoteData.match({ notAsked: () => [], loading: () => [], failure: () => [], success: (value) => [value] }),
	);

	expectTypeOf(out).toEqualTypeOf<number[]>();
});

test("match: unrelated handler returns widen to their union", () => {
	const state: RemoteData<string, number> = constTruthyBool()
		? RemoteData.make.success(1)
		: RemoteData.make.failure("warn");

	const out = pipe(
		state,
		RemoteData.match({
			notAsked: () => "not asked",
			loading: () => 0,
			failure: async (error) => await Promise.resolve(error.length),
			success: (value) => value * 2,
		}),
	);

	expectTypeOf(out).toEqualTypeOf<string | number | Promise<number>>();
});

test("match: a choice between variant-only states reaches the matching handlers", () => {
	const choice: RemoteData.Success<number> | RemoteData.Failure<string> = constTruthyBool()
		? RemoteData.make.success(1)
		: RemoteData.make.failure("warn");

	const out = pipe(
		choice,
		RemoteData.match({
			notAsked: () => 0,
			loading: () => 0,
			failure: (error) => {
				expectTypeOf(error).toEqualTypeOf<string>();

				return error.length;
			},
			success: (value) => {
				expectTypeOf(value).toEqualTypeOf<number>();

				return value + 1;
			},
		}),
	);

	expectTypeOf(out).toEqualTypeOf<number>();
});

test("match: a generic handler keeps its inferred payload type", () => {
	const identity = <T>(value: T): T => value;
	const state: RemoteData<string, number> = constTruthyBool()
		? RemoteData.make.success(1)
		: RemoteData.make.failure("warn");

	const out = pipe(
		state,
		RemoteData.match({ notAsked: () => 0, loading: () => 0, failure: () => 0, success: identity }),
	);

	expectTypeOf(out).toEqualTypeOf<number>();
});

test("match: explicit type arguments resolve on the shared-return overload", () => {
	const mapper = RemoteData.match<string, number, string>({
		notAsked: () => "not asked",
		loading: () => "loading",
		failure: (error) => `failure: ${error}`,
		success: (value) => `success: ${value}`,
	});

	expectTypeOf(mapper).toEqualTypeOf<(remoteData: RemoteData<string, number>) => string>();
});

test("match: a standalone annotated mapper keeps its precise input type", () => {
	const mapper = RemoteData.match({
		notAsked: () => "not asked",
		loading: () => "loading",
		failure: (error: string) => `failure: ${error}`,
		success: (value: number) => `success: ${value}`,
	});

	expectTypeOf(mapper).toEqualTypeOf<(remoteData: RemoteData<string, number>) => string>();

	// @ts-expect-error - the mapper accepts only RemoteData<string, number>
	mapper(RemoteData.make.success("wrong"));
});

test("match: a cases object missing a handler is rejected", () => {
	// @ts-expect-error - the 'success' handler is required
	RemoteData.match({ notAsked: () => "not asked", loading: () => "loading", failure: (error: string) => error });

	expectTypeOf(
		RemoteData.match({
			notAsked: () => 0,
			loading: () => 0,
			failure: (error: string) => error.length,
			success: (value: number) => value,
		}),
	).toBeFunction();
});

test("matchValue & match: preserve handler object-literal discriminants", () => {
	const state: RemoteData<string, number> = constTruthyBool()
		? RemoteData.make.success(1)
		: RemoteData.make.failure("bad");

	const direct = RemoteData.matchValue(state, {
		notAsked: () => ({ kind: "notAsked" }),
		loading: () => ({ kind: "loading" }),
		failure: (error) => ({ kind: "failure", error }),
		success: (value) => ({ kind: "success", value }),
	});

	expectTypeOf(direct).toEqualTypeOf<
		| { readonly kind: "notAsked"; }
		| { readonly kind: "loading"; }
		| { readonly kind: "failure"; readonly error: string; }
		| { readonly kind: "success"; readonly value: number; }
	>();

	const piped = pipe(
		state,
		RemoteData.match({
			notAsked: () => ({ kind: "notAsked" }),
			loading: () => ({ kind: "loading" }),
			failure: (error) => ({ kind: "failure", error }),
			success: (value) => ({ kind: "success", value }),
		}),
	);

	expectTypeOf(piped).toEqualTypeOf<
		| { readonly kind: "notAsked"; }
		| { readonly kind: "loading"; }
		| { readonly kind: "failure"; readonly error: string; }
		| { readonly kind: "success"; readonly value: number; }
	>();
});

test("matchValue: ignores metadata fields on a pre-declared handler bundle", () => {
	const state: RemoteData<string, number> = constTruthyBool()
		? RemoteData.make.success(1)
		: RemoteData.make.failure("bad");
	const handlers = {
		notAsked: () => "not asked",
		loading: () => "loading",
		failure: (error: string) => error,
		success: (value: number) => String(value),
		label: "state",
	};

	const out = RemoteData.matchValue(state, handlers);

	expectTypeOf(out).toEqualTypeOf<string>();
});

test("matchValue: a single-variant input types absent handler channels as never", () => {
	const out = RemoteData.matchValue(RemoteData.make.success(1), {
		notAsked: () => 0,
		loading: () => 0,
		failure: (error) => {
			expectTypeOf(error).toBeNever();

			return 0;
		},
		success: (value) => value + 1,
	});

	expectTypeOf(out).toEqualTypeOf<number>();
});

test("match: annotated standalone cases infer channels and each return", () => {
	const state: RemoteData<string, number> = constTruthyBool()
		? RemoteData.make.success(1)
		: RemoteData.make.failure("bad");

	const tagged = RemoteData.match({
		notAsked: () => ({ kind: "notAsked" }),
		loading: () => ({ kind: "loading" }),
		failure: (error: string) => ({ kind: "failure", error }),
		success: (value: number) => ({ kind: "success", value }),
	})(state);

	expectTypeOf(tagged).toEqualTypeOf<
		| { readonly kind: "notAsked"; }
		| { readonly kind: "loading"; }
		| { readonly kind: "failure"; readonly error: string; }
		| { readonly kind: "success"; readonly value: number; }
	>();

	const label = RemoteData.match({
		notAsked: () => "not asked",
		loading: () => "loading",
		failure: (error: string) => `failure: ${error}`,
		success: (value: number) => `success: ${value}`,
	})(state);

	expectTypeOf(label).toEqualTypeOf<string>();

	const standalone = RemoteData.match({
		notAsked: () => "not asked",
		loading: () => "loading",
		failure: () => "failure",
		success: () => "success",
	});

	expectTypeOf(standalone(state)).toEqualTypeOf<string>();

	const piped = pipe(
		state,
		RemoteData.match({
			notAsked: () => "not asked",
			loading: () => "loading",
			failure: (error: string) => `failure: ${error}`,
			success: (value: number) => `success: ${value}`,
		}),
	);

	expectTypeOf(piped).toEqualTypeOf<string>();

	const explicit = RemoteData.match<string, number, number>({
		notAsked: () => 0,
		loading: () => 0,
		failure: (error) => error.length,
		success: (value) => value,
	});

	expectTypeOf(explicit).toEqualTypeOf<(remoteData: RemoteData<string, number>) => number>();
});

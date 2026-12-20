import { constTruthyBool } from "#test-utils";
import { expectTypeOf, test } from "vitest";
import { pipe } from "../../Composition/pipe.ts";
import type { Maybe } from "../Maybe.ts";
import { Pair } from "../Pair.ts";
import { These } from "../These.ts";

test("make: constructs exact variant types", () => {
	const first = These.make.first(42);

	expectTypeOf(first).toEqualTypeOf<These.First<number>>();
	expectTypeOf(first.kind).toEqualTypeOf<"First">();
	expectTypeOf(first.first).toEqualTypeOf<number>();

	const second = These.make.second("warn");

	expectTypeOf(second).toEqualTypeOf<These.Second<string>>();
	expectTypeOf(second.kind).toEqualTypeOf<"Second">();
	expectTypeOf(second.second).toEqualTypeOf<string>();

	const both = These.make.both(42, "warn");

	expectTypeOf(both).toEqualTypeOf<These.Both<number, string>>();
	expectTypeOf(both.kind).toEqualTypeOf<"Both">();
	expectTypeOf(both.first).toEqualTypeOf<number>();
	expectTypeOf(both.second).toEqualTypeOf<string>();
});

test("is guards: narrows These to individual variant subtypes", () => {
	const naturalUnion: These<number, string> = constTruthyBool()
		? These.make.first(42)
		: constTruthyBool()
		? These.make.second("warn")
		: These.make.both(42, "warn");

	if (These.is.first(naturalUnion)) {
		expectTypeOf(naturalUnion).toEqualTypeOf<These.First<number>>();
		expectTypeOf(naturalUnion.first).toEqualTypeOf<number>();
		// @ts-expect-error - second does not exist on First
		expectTypeOf(naturalUnion.second).toBeUndefined();
	} else if (These.is.second(naturalUnion)) {
		expectTypeOf(naturalUnion).toEqualTypeOf<These.Second<string>>();
		expectTypeOf(naturalUnion.second).toEqualTypeOf<string>();
		// @ts-expect-error - first does not exist on Second
		expectTypeOf(naturalUnion.first).toBeUndefined();
	} else if (These.is.both(naturalUnion)) {
		expectTypeOf(naturalUnion).toEqualTypeOf<These.Both<number, string>>();
		expectTypeOf(naturalUnion.first).toEqualTypeOf<number>();
		expectTypeOf(naturalUnion.second).toEqualTypeOf<string>();
	}
});

test("hasFirst & hasSecond: checks presence of first or second channel", () => {
	const naturalUnion: These<number, string> = constTruthyBool()
		? These.make.first(42)
		: constTruthyBool()
		? These.make.second("warn")
		: These.make.both(42, "warn");

	if (These.hasFirst(naturalUnion)) {
		expectTypeOf(naturalUnion).toEqualTypeOf<These.First<number> | These.Both<number, string>>();
		expectTypeOf(naturalUnion.first).toEqualTypeOf<number>();
	}

	if (These.hasSecond(naturalUnion)) {
		expectTypeOf(naturalUnion).toEqualTypeOf<These.Second<string> | These.Both<number, string>>();
		expectTypeOf(naturalUnion.second).toEqualTypeOf<string>();
	}
});

test("mapFirst: transforms first channel and preserves second channel", () => {
	const naturalUnion: These<number, string> = constTruthyBool() ? These.make.first(42) : These.make.second("warn");

	const mapped = pipe(naturalUnion, These.mapFirst((n) => n.toString()));

	expectTypeOf(mapped).toEqualTypeOf<These<string, string>>();
});

test("mapSecond: transforms second channel and preserves first channel", () => {
	const naturalUnion: These<number, string> = constTruthyBool() ? These.make.first(42) : These.make.second("warn");

	const mapped = pipe(naturalUnion, These.mapSecond((s) => s.length));

	expectTypeOf(mapped).toEqualTypeOf<These<number, number>>();
});

test("mapBoth: transforms both channels simultaneously", () => {
	const naturalUnion: These<number, string> = constTruthyBool() ? These.make.first(42) : These.make.second("warn");

	const mapped = pipe(naturalUnion, These.mapBoth((n) => n > 0, (s) => s.length));

	expectTypeOf(mapped).toEqualTypeOf<These<boolean, number>>();
});

test("chainFirst: chains first computation and unifies second channels", () => {
	const naturalUnion: These<number, string> = constTruthyBool() ? These.make.first(42) : These.make.second("warn");

	const chained = pipe(
		naturalUnion,
		These.chainFirst((n) => constTruthyBool() ? These.make.first(n > 0) : These.make.second(new Error("validation"))),
	);

	expectTypeOf(chained).toEqualTypeOf<These<boolean, string | Error>>();
});

test("chainSecond: chains second computation and unifies first channels", () => {
	const naturalUnion: These<number, string> = constTruthyBool() ? These.make.first(42) : These.make.second("warn");

	const chained = pipe(
		naturalUnion,
		These.chainSecond((s) => constTruthyBool() ? These.make.second(s.length) : These.make.first(true)),
	);

	expectTypeOf(chained).toEqualTypeOf<These<number | boolean, number>>();
});

test("match: handles all three variants with unified return type", () => {
	const naturalUnion: These<number, string> = constTruthyBool() ? These.make.first(42) : These.make.second("warn");

	const matched = pipe(
		naturalUnion,
		These.match({ first: (n) => `num: ${n}`, second: (s) => `str: ${s}`, both: (n, s) => `both: ${n}-${s}` }),
	);

	expectTypeOf(matched).toEqualTypeOf<string>();

	// @ts-expect-error - missing both handler
	pipe(naturalUnion, These.match({ first: (n) => n, second: (s) => s.length }));
});

test("getFirstOrElse & getSecondOrElse: retrieves value or fallback without collapse", () => {
	const naturalUnion: These<number, string> = constTruthyBool() ? These.make.first(42) : These.make.second("warn");

	const firstWiden = pipe(naturalUnion, These.getFirstOrElse(() => "fallback"));

	expectTypeOf(firstWiden).toEqualTypeOf<number | string>();

	const secondWiden = pipe(naturalUnion, These.getSecondOrElse(() => 999));

	expectTypeOf(secondWiden).toEqualTypeOf<string | number>();
});

test("tapFirst, tapSecond, tapBoth: executes side effects without altering channels", () => {
	const naturalUnion: These<number, string> = constTruthyBool() ? These.make.first(42) : These.make.second("warn");

	const tappedFirst = pipe(
		naturalUnion,
		These.tapFirst((n) => {
			expectTypeOf(n).toEqualTypeOf<number>();
		}),
	);

	expectTypeOf(tappedFirst).toEqualTypeOf<These<number, string>>();

	const tappedSecond = pipe(
		naturalUnion,
		These.tapSecond((s) => {
			expectTypeOf(s).toEqualTypeOf<string>();
		}),
	);

	expectTypeOf(tappedSecond).toEqualTypeOf<These<number, string>>();

	const tappedBoth = pipe(
		naturalUnion,
		These.tapBoth((n, s) => {
			expectTypeOf(n).toEqualTypeOf<number>();
			expectTypeOf(s).toEqualTypeOf<string>();
		}),
	);

	expectTypeOf(tappedBoth).toEqualTypeOf<These<number, string>>();
});

test("converters: to.Pair and from.Pair", () => {
	const naturalUnion: These<number, string> = constTruthyBool() ? These.make.first(42) : These.make.second("warn");

	const asMaybePair = These.to.Pair(naturalUnion);

	expectTypeOf(asMaybePair).toEqualTypeOf<Maybe<Pair<number, string>>>();

	const pair = Pair.make(42, "warn");
	const asBoth = These.from.Pair(pair);

	expectTypeOf(asBoth).toEqualTypeOf<These.Both<number, string>>();
});

test("swap: interchanges first and second channels", () => {
	const naturalUnion: These<number, string> = constTruthyBool() ? These.make.first(42) : These.make.second("warn");

	const swapped = These.swap(naturalUnion);

	expectTypeOf(swapped).toEqualTypeOf<These<string, number>>();
});

test("getFirstOrElse: an absent first channel yields the fallback type, not unknown", () => {
	expectTypeOf(These.getFirstOrElse(() => null)(These.make.second("warn"))).toEqualTypeOf<null>();
});

test("getSecondOrElse: an absent second channel yields the fallback type, not unknown", () => {
	expectTypeOf(These.getSecondOrElse(() => "none")(These.make.first(5))).toEqualTypeOf<string>();
});

test("matchValue: keeps handler payload channels typed", () => {
	const naturalUnion: These<number, string> = constTruthyBool() ? These.make.first(42) : These.make.second("warn");

	const out = These.matchValue(naturalUnion, {
		first: (value) => {
			expectTypeOf(value).toEqualTypeOf<number>();

			return value * 2;
		},
		second: (value) => {
			expectTypeOf(value).toEqualTypeOf<string>();

			return value.length;
		},
		both: (first, second) => {
			expectTypeOf(first).toEqualTypeOf<number>();
			expectTypeOf(second).toEqualTypeOf<string>();

			return first + second.length;
		},
	});

	expectTypeOf(out).toEqualTypeOf<number>();
});

test("matchValue: collapses same-type handler returns", () => {
	const naturalUnion: These<number, string> = constTruthyBool() ? These.make.first(42) : These.make.second("warn");

	const size = These.matchValue(naturalUnion, {
		first: (value) => value,
		second: (value) => value.length,
		both: (first, second) => first + second.length,
	});

	expectTypeOf(size).toEqualTypeOf<number>();
});

test("match: pipe form unifies disjoint handler returns when one return is annotated", () => {
	const naturalUnion: These<number, string> = constTruthyBool() ? These.make.first(42) : These.make.second("warn");

	const out = pipe(
		naturalUnion,
		These.match({ first: (value): number | string => value, second: (value) => value, both: (first) => first }),
	);

	expectTypeOf(out).toEqualTypeOf<number | string>();
});

test("matchValue: widens unrelated handler returns to their union", () => {
	const naturalUnion: These<number, string> = constTruthyBool() ? These.make.first(42) : These.make.second("warn");

	const out = These.matchValue(naturalUnion, {
		first: (value) => value,
		second: (value) => value,
		both: (first, second) => `${first}/${second}`,
	});

	expectTypeOf(out).toEqualTypeOf<number | string>();
});

test("matchValue: unifies array results as a mutable array", () => {
	const tag = String("staff");
	const naturalUnion: These<{ name: string; }, string> = constTruthyBool()
		? These.make.first({ name: tag })
		: These.make.second("warn");

	const tags = These.matchValue(naturalUnion, {
		first: (value) => [value.name],
		second: () => [],
		both: (first) => [first.name],
	});
	tags.push("admin");
	const sendToApi = (_items: string[]): void => {};
	sendToApi(tags);

	expectTypeOf(tags).toEqualTypeOf<string[]>();
});

test("matchValue: widens nested handler arrays while preserving discriminants", () => {
	const user = { name: "Alice" };
	const naturalUnion = constTruthyBool() ? These.make.first(user) : These.make.second("warn");

	const view = These.matchValue(naturalUnion, {
		first: (value) => ({ kind: "first", tags: [value.name], meta: { state: "ready" } }),
		second: () => ({ kind: "second" }),
		both: (value) => ({ kind: "both", tags: [value.name] }),
	});

	expectTypeOf(view).toEqualTypeOf<
		{ readonly kind: "first"; readonly tags: [string]; readonly meta: { readonly state: "ready"; }; } | {
			readonly kind: "second";
		} | { readonly kind: "both"; readonly tags: [string]; }
	>();

	if (view.kind === "first") {
		view.tags.push("admin");

		expectTypeOf(view.meta.state).toEqualTypeOf<"ready">();
	}
});

test("match: curried pipe form infers both channels from the piped data", () => {
	const naturalUnion: These<number, string> = constTruthyBool() ? These.make.first(42) : These.make.second("warn");

	const rendered = pipe(
		naturalUnion,
		These.match({ first: (value) => `n:${value}`, second: (value) => `s:${value}`, both: (f, s) => `${f}-${s}` }),
	);

	expectTypeOf(rendered).toEqualTypeOf<string>();
});

test("negative: matchValue cases must be exhaustive", () => {
	const naturalUnion: These<number, string> = constTruthyBool() ? These.make.first(42) : These.make.second("warn");

	// @ts-expect-error Missing 'both' handler in matchValue cases
	expectTypeOf(These.matchValue(naturalUnion, { first: (v) => v, second: (v) => v.length })).toBeNumber();
});

test("match: related handler returns unify to the wider type", () => {
	const value: These<number, string> = constTruthyBool() ? These.make.first(1) : These.make.second("warn");

	const out = pipe(value, These.match({ first: (first) => [first], second: () => [], both: (first) => [first] }));

	expectTypeOf(out).toEqualTypeOf<number[]>();
});

test("match: unrelated handler returns widen to their union", () => {
	const value: These<number, string> = constTruthyBool() ? These.make.first(1) : These.make.second("warn");

	const out = pipe(
		value,
		These.match({
			first: async (first) => await Promise.resolve(first * 2),
			second: () => "warn",
			both: () => ({ note: "both" }),
		}),
	);

	expectTypeOf(out).toEqualTypeOf<Promise<number> | string | { readonly note: "both"; }>();
});

test("match: a choice between variant-only inputs reaches both channels", () => {
	const choice: These<never, number> | These<string, never> = constTruthyBool()
		? These.make.second(1)
		: These.make.first("label");

	const out = pipe(
		choice,
		These.match({
			first: (first) => {
				expectTypeOf(first).toEqualTypeOf<string>();

				return first.length;
			},
			second: (second) => {
				expectTypeOf(second).toEqualTypeOf<number>();

				return second + 1;
			},
			both: (first, second) => {
				expectTypeOf(first).toEqualTypeOf<string>();
				expectTypeOf(second).toEqualTypeOf<number>();

				return first.length + second;
			},
		}),
	);

	expectTypeOf(out).toEqualTypeOf<number>();
});

test("match: a generic handler keeps its inferred payload type", () => {
	const identity = <T>(value: T): T => value;
	const value: These<number, string> = constTruthyBool() ? These.make.first(1) : These.make.second("warn");

	const out = pipe(value, These.match({ first: identity, second: () => 0, both: identity }));

	expectTypeOf(out).toEqualTypeOf<number>();
});

test("match: explicit type arguments resolve on the shared-return overload", () => {
	const mapper = These.match<number, string, number>({
		first: (first) => first,
		second: (second) => second.length,
		both: (first, second) => first + second.length,
	});

	expectTypeOf(mapper).toEqualTypeOf<(these: These<number, string>) => number>();
});

test("match: a standalone annotated mapper keeps its precise input type", () => {
	const mapper = These.match({
		first: (first: number) => `${first}`,
		second: (second: string) => second,
		both: (first: number, second: string) => `${first}-${second}`,
	});

	expectTypeOf(mapper).toEqualTypeOf<(these: These<number, string>) => string>();

	// @ts-expect-error - the mapper accepts only These<number, string>
	mapper(These.make.first(true));
});

test("match: a cases object missing a handler is rejected", () => {
	// @ts-expect-error - the 'both' handler is required
	These.match({ first: (first: number) => first, second: (second: string) => second.length });

	expectTypeOf(
		These.match({
			first: (first: number) => first,
			second: (second: string) => second.length,
			both: (first: number, second: string) => first + second.length,
		}),
	).toBeFunction();
});

test("matchValue & match: preserve handler object-literal discriminants", () => {
	const these: These<number, string> = constTruthyBool() ? These.make.first(1) : These.make.second("warn");

	const direct = These.matchValue(these, {
		first: (first) => ({ kind: "first", first }),
		second: (second) => ({ kind: "second", second }),
		both: (first, second) => ({ kind: "both", first, second }),
	});

	expectTypeOf(direct).toEqualTypeOf<
		{ readonly kind: "first"; readonly first: number; } | { readonly kind: "second"; readonly second: string; } | {
			readonly kind: "both";
			readonly first: number;
			readonly second: string;
		}
	>();

	const piped = pipe(
		these,
		These.match({
			first: (first) => ({ kind: "first", first }),
			second: (second) => ({ kind: "second", second }),
			both: (first, second) => ({ kind: "both", first, second }),
		}),
	);

	expectTypeOf(piped).toEqualTypeOf<
		{ readonly kind: "first"; readonly first: number; } | { readonly kind: "second"; readonly second: string; } | {
			readonly kind: "both";
			readonly first: number;
			readonly second: string;
		}
	>();
});

test("matchValue: ignores metadata fields on a pre-declared handler bundle", () => {
	const these: These<number, string> = constTruthyBool() ? These.make.first(1) : These.make.second("warn");
	const handlers = {
		first: (first: number) => first,
		second: (second: string) => second.length,
		both: (first: number, second: string) => first + second.length,
		label: "these",
	};

	const out = These.matchValue(these, handlers);

	expectTypeOf(out).toEqualTypeOf<number>();
});

test("matchValue: a single-variant input types absent handler channels as never", () => {
	const firstOnly = These.make.first<number>(1);

	const out = These.matchValue(firstOnly, {
		first: (first) => first + 1,
		second: (second) => {
			expectTypeOf(second).toBeNever();

			return 0;
		},
		both: (first, second) => {
			expectTypeOf(first).toEqualTypeOf<number>();
			expectTypeOf(second).toBeNever();

			return first;
		},
	});

	expectTypeOf(out).toEqualTypeOf<number>();
});

test("match: annotated standalone cases infer channels and each return", () => {
	const these: These<number, string> = constTruthyBool() ? These.make.first(1) : These.make.second("warn");

	const tagged = These.match({
		first: (first: number) => ({ kind: "first", first }),
		second: (second: string) => ({ kind: "second", second }),
		both: (first: number, second: string) => ({ kind: "both", first, second }),
	})(these);

	expectTypeOf(tagged).toEqualTypeOf<
		{ readonly kind: "first"; readonly first: number; } | { readonly kind: "second"; readonly second: string; } | {
			readonly kind: "both";
			readonly first: number;
			readonly second: string;
		}
	>();

	const label = These.match({
		first: (first: number) => `${first}`,
		second: (second: string) => second,
		both: (first: number, second: string) => `${first}-${second}`,
	})(these);

	expectTypeOf(label).toEqualTypeOf<string>();

	const standalone = These.match({ first: () => "first", second: () => "second", both: () => "both" });

	expectTypeOf(standalone(these)).toEqualTypeOf<string>();

	const piped = pipe(
		these,
		These.match({
			first: (first: number) => `${first}`,
			second: (second: string) => second,
			both: (first: number, second: string) => `${first}-${second}`,
		}),
	);

	expectTypeOf(piped).toEqualTypeOf<string>();

	const explicit = These.match<number, string, string>({
		first: (first) => `${first}`,
		second: (second) => second,
		both: (first, second) => `${first}-${second}`,
	});

	expectTypeOf(explicit).toEqualTypeOf<(these: These<number, string>) => string>();
});

test("match: shared-return overload normalises the handler return", () => {
	const literal = These.match<number, string, "first" | "second" | "both">({
		first: () => "first",
		second: () => "second",
		both: () => "both",
	});

	expectTypeOf(literal).toEqualTypeOf<(these: These<number, string>) => string>();

	const tagged = These.match<
		number,
		string,
		{ kind: "first"; first: number; } | { kind: "second"; second: string; } | {
			kind: "both";
			first: number;
			second: string;
		}
	>({
		first: (first) => ({ kind: "first", first }),
		second: (second) => ({ kind: "second", second }),
		both: (first, second) => ({ kind: "both", first, second }),
	});

	expectTypeOf(tagged).toEqualTypeOf<
		(
			these: These<number, string>,
		) => { kind: "first"; first: number; } | { kind: "second"; second: string; } | {
			kind: "both";
			first: number;
			second: string;
		}
	>();

	const explicit = These.match<number, string, string>({
		first: (first) => `${first}`,
		second: (second) => second,
		both: (first, second) => `${first}-${second}`,
	});

	expectTypeOf(explicit).toEqualTypeOf<(these: These<number, string>) => string>();
});

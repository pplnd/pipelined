import { expectTypeOf, test } from "vitest";
import { pipe } from "../../Composition/pipe.ts";
import { Lens } from "../Lens.ts";
import { Logged } from "../Logged.ts";
import type { Pair } from "../Pair.ts";

test("make: infers never log channel for single-argument construction", () => {
	const init = Logged.make(42);

	expectTypeOf(init).toEqualTypeOf<Logged<never, number>>();
});

test("make: infers explicit log channel when initial array is supplied", () => {
	const init = Logged.make("order_1", ["created"]);

	expectTypeOf(init).toEqualTypeOf<Logged<string, string>>();
});

test("from.entry: creates container with undefined value and specified log type", () => {
	const entry = Logged.from.entry("started");

	expectTypeOf(entry).toEqualTypeOf<Logged<string, undefined>>();

	const numEntry = Logged.from.entry(404);

	expectTypeOf(numEntry).toEqualTypeOf<Logged<number, undefined>>();
});

test("to.Pair: extracts Pair tuple with preserved value and log channels", () => {
	const init = Logged.make("order_1", ["created"]);
	const pair = Logged.to.Pair(init);

	expectTypeOf(pair).toEqualTypeOf<Pair<string, ReadonlyArray<string>>>();
});

test("map: preserves log channel without collapsing to unknown", () => {
	const init = Logged.make("hello", ["greeting"]);
	const mapped = pipe(init, Logged.map((s) => s.length));

	expectTypeOf(mapped).toEqualTypeOf<Logged<string, number>>();
});

test("mapLog: transforms log channel while preserving value type", () => {
	const init = Logged.make(42, [1, 2, 3]);
	const mapped = pipe(init, Logged.mapLog((n) => `entry_${n}`));

	expectTypeOf(mapped).toEqualTypeOf<Logged<string, number>>();
});

test("chain: unifies disparate log channels into a union", () => {
	const init = Logged.make(42, ["init"]);
	const chained = pipe(init, Logged.chain((n) => Logged.make(n.toString(), [100])));

	expectTypeOf(chained).toEqualTypeOf<Logged<string | number, string>>();
});

test("apply: applies wrapped function and unifies log channels", () => {
	const fn = Logged.make((n: number) => `${n}!`, [true]);
	const arg = Logged.make(42, ["arg"]);
	const applied = pipe(fn, Logged.apply(arg));

	expectTypeOf(applied).toEqualTypeOf<Logged<boolean | string, string>>();
});

test("tap & tapLog: preserve exact container types", () => {
	const init = Logged.make(42, ["init"]);
	const tapped = pipe(init, Logged.tap((_n: number) => {}));

	expectTypeOf(tapped).toEqualTypeOf<Logged<string, number>>();

	const tappedLog = pipe(init, Logged.tapLog((_logs) => {}));

	expectTypeOf(tappedLog).toEqualTypeOf<Logged<string, number>>();
});

test("assign & assignTo: accumulate object fields and combine log channels", () => {
	const bound = pipe(
		Logged.make(42, ["start"]),
		Logged.assignTo("first"),
		Logged.assign("second", ({ first }) => Logged.make(first > 0, [1])),
	);

	expectTypeOf(bound).toEqualTypeOf<Logged<string | number, { first: number; } & { second: boolean; }>>();
});

test("focus: focuses computation via Lens and accumulates logs", () => {
	type State = { count: number; name: string; };
	const countLens = Lens.from.property<State>()("count");
	const stateLogged = Logged.make<string, State>({ count: 10, name: "demo" }, ["init"]);

	const focused = pipe(stateLogged, Logged.focus(countLens)((c) => Logged.make(c + 1, [200])));

	expectTypeOf(focused).toEqualTypeOf<Logged<string | number, State>>();
});

test("chain: negative compilation assertions", () => {
	const init = Logged.make(42);

	// @ts-expect-error chain callback must return a Logged container
	expectTypeOf(pipe(init, Logged.chain((n) => n * 2))).toBeObject();
});

test("apply: negative compilation assertions", () => {
	const fn = Logged.make((n: number) => n * 2);

	// @ts-expect-error argument to apply must be a Logged container
	expectTypeOf(pipe(fn, Logged.apply(42))).toBeObject();
});

test("focus: negative compilation assertions", () => {
	type State = { count: number; };
	const countLens = Lens.from.property<State>()("count");
	const stateLogged = Logged.make<string, State>({ count: 10 });

	// @ts-expect-error focus callback must return a Logged container matching the focused property type
	expectTypeOf(pipe(stateLogged, Logged.focus(countLens)((c) => c + 1))).toBeObject();
});

test("assignTo: one runtime choice produces one field", () => {
	type Field = { home: number; } | { office: number; };
	const select = (key: "home" | "office") => pipe(Logged.make(1), Logged.assignTo(key));

	expectTypeOf(select("office")).toEqualTypeOf<Logged<never, Field>>();
});

test("assign: a key that can collide with the piped accumulator is rejected", () => {
	const logged: Logged<never, { name: string; }> = Logged.make({ name: "Joe" });

	// @ts-expect-error — a key chosen at runtime may equal an existing field
	pipe(logged, Logged.assign(String("name"), () => Logged.make(1)));

	const allowed = pipe(logged, Logged.assign("visits", () => Logged.make(1)));

	expectTypeOf(allowed).toEqualTypeOf<Logged<never, { name: string; } & { visits: number; }>>();
});

test("assign: a reusable step preserves the accumulator, log channel, and fresh-key guard", () => {
	const logged: Logged<"start", { name: string; }> = Logged.make({ name: "Joe" }, ["start"]);
	const step = Logged.assign("visits", () => Logged.make(1, [2]));
	const piped = pipe(logged, step);
	const direct = step(logged);

	expectTypeOf(piped).toEqualTypeOf<Logged<"start" | number, { name: string; } & { visits: number; }>>();
	expectTypeOf(direct).toEqualTypeOf<Logged<"start" | number, { name: string; } & { visits: number; }>>();

	const colliding = Logged.assign("name", () => Logged.make(1));

	// @ts-expect-error — a reusable step that collides with an existing field is rejected in pipe
	pipe(logged, colliding);
	// @ts-expect-error — a reusable step that collides with an existing field is rejected when applied directly
	colliding(logged);

	const dynamicColliding = Logged.assign(String("name"), () => Logged.make(1));

	// @ts-expect-error — a runtime key may equal an existing field
	pipe(logged, dynamicColliding);
	// @ts-expect-error — a runtime key may equal an existing field
	dynamicColliding(logged);
});

test("assign: a reusable step receives an annotated accumulator directly", () => {
	const logged: Logged<never, { name: string; }> = Logged.make({ name: "Joe" });
	const step = Logged.assign("visits", (accumulator: { name: string; }) => Logged.make(accumulator.name.length));
	const direct = step(logged);

	expectTypeOf(direct).toEqualTypeOf<Logged<never, { name: string; } & { visits: number; }>>();
});

test("assign: an unannotated direct call sees the opaque accumulator", () => {
	const logged: Logged<never, { name: string; }> = Logged.make({ name: "Joe" });

	// @ts-expect-error — a direct call cannot infer the accumulator, so `accumulator` is `{}` here
	Logged.assign("visits", (accumulator) => Logged.make(accumulator.name.length))(logged);

	const piped = pipe(logged, Logged.assign("visits", (accumulator) => Logged.make(accumulator.name.length)));

	expectTypeOf(piped).toEqualTypeOf<Logged<never, { name: string; } & { visits: number; }>>();
});

import { constTruthyBool } from "#test-utils";
import { expectTypeOf, test } from "vitest";
import { pipe } from "../../Composition/pipe.ts";
import { Lens } from "../Lens.ts";
import { State } from "../State.ts";

test("make, get, put, modify: constructs fundamental state operations", () => {
	const pure = State.make<number, string>("hello");

	expectTypeOf(pure).toEqualTypeOf<State<number, string>>();

	const getter = State.get<number>();

	expectTypeOf(getter).toEqualTypeOf<State<number, number>>();

	const putter = State.put<number>(42);

	expectTypeOf(putter).toEqualTypeOf<State<number, undefined>>();

	const modifier = State.modify<number>((n) => n + 1);

	expectTypeOf(modifier).toEqualTypeOf<State<number, undefined>>();
});

test("map: transforms produced value and preserves state threading", () => {
	const st = State.make<string, number>(42);
	const mapped = pipe(st, State.map((n) => n.toString()));

	expectTypeOf(mapped).toEqualTypeOf<State<string, string>>();
});

test("chain: sequences computations while threading state type", () => {
	const st = State.make<string, number>(42);
	const chained = pipe(st, State.chain((n) => State.make<string, boolean>(n > 0)));

	expectTypeOf(chained).toEqualTypeOf<State<string, boolean>>();
});

test("apply: applies wrapped function to wrapped argument", () => {
	const fnState = State.make<string, (n: number) => boolean>((n) => n > 0);
	const argState = State.make<string, number>(42);

	const applied = pipe(fnState, State.apply(argState));

	expectTypeOf(applied).toEqualTypeOf<State<string, boolean>>();
});

test("tap: executes side effect on produced value without altering types", () => {
	const st = State.make<string, number>(42);
	const tapped = pipe(
		st,
		State.tap((n) => {
			expectTypeOf(n).toEqualTypeOf<number>();
		}),
	);

	expectTypeOf(tapped).toEqualTypeOf<State<string, number>>();
});

test("run, evaluate, execute: unpacks state computation results", () => {
	const st = State.make<string, number>(42);

	const runResult = pipe(st, State.run("initial"));

	expectTypeOf(runResult).toEqualTypeOf<readonly [number, string]>();

	const evalResult = pipe(st, State.evaluate("initial"));

	expectTypeOf(evalResult).toEqualTypeOf<number>();

	const execResult = pipe(st, State.execute("initial"));

	expectTypeOf(execResult).toEqualTypeOf<string>();
});

test("assign & assignTo: accumulates record fields over state operations", () => {
	const bound = pipe(
		State.make<number, string>("hello"),
		State.assignTo("text"),
		State.assign("length", ({ text }) => State.make<number, number>(text.length)),
	);

	expectTypeOf(bound).toEqualTypeOf<State<number, { text: string; } & { length: number; }>>();
});

test("focus: projects state operation onto sub-state using Lens", () => {
	type User = { id: number; profile: { age: number; }; };
	const profileLens: Lens<User, { age: number; }> = { get: (u) => u.profile, set: (p) => (u) => ({ ...u, profile: p }) };

	const subOp = State.modify<{ age: number; }>((p) => ({ age: p.age + 1 }));
	const focused = pipe(subOp, State.focus(profileLens));

	expectTypeOf(focused).toEqualTypeOf<State<User, undefined>>();
});

test("negative: enforces state invariants and parameter types at compile time", () => {
	const st = State.make<number, string>("hello");

	// @ts-expect-error run expects initial state of type number, but received string
	expectTypeOf(pipe(st, State.run("not-a-number"))).toBeObject();

	// @ts-expect-error evaluate expects initial state of type number, but received boolean
	expectTypeOf(pipe(st, State.evaluate(true))).toBeString();

	// @ts-expect-error execute expects initial state of type number, but received object
	expectTypeOf(pipe(st, State.execute({}))).toBeNumber();

	// @ts-expect-error modify callback must return the same state type number, not string
	expectTypeOf(State.modify<number>((_n) => "invalid")).toBeFunction();

	type User = { id: number; profile: { age: number; }; };
	const idLens: Lens<User, number> = { get: (u) => u.id, set: (id) => (u) => ({ ...u, id }) };
	const strOp = State.modify<string>((s) => s.toUpperCase());

	// @ts-expect-error focus requires lens target type to match sub-operation state type
	expectTypeOf(pipe(strOp, State.focus(idLens))).toBeFunction();

	// @ts-expect-error apply requires piped state to hold a function value, but received State<number, string>
	expectTypeOf(pipe(st, State.apply(State.make<number, number>(42)))).toBeFunction();
});

test("assignTo: one runtime choice produces one field", () => {
	type Field = { home: number; } | { office: number; };
	const select = (key: "home" | "office") => pipe(State.get<number>(), State.assignTo(key));

	expectTypeOf(select("office")).toEqualTypeOf<State<number, Field>>();
});

test("assign: a key that can collide with the piped accumulator is rejected", () => {
	const state: State<number, { name: string; }> = State.make({ name: "Joe" });

	// @ts-expect-error — a key chosen at runtime may equal an existing field
	pipe(state, State.assign(String("name"), () => State.make(1)));

	const allowed = pipe(state, State.assign("visits", () => State.make(1)));

	expectTypeOf(allowed).toEqualTypeOf<State<number, { name: string; } & { visits: number; }>>();
});

test("assign: direct call infers the state type from a concrete state", () => {
	const state: State<number, { name: string; }> = State.make({ name: "Joe" });

	const assigned = State.assign("visits", () => State.make(1))(state);

	expectTypeOf(assigned).toEqualTypeOf<State<number, { name: string; } & { visits: number; }>>();
});

test("assign: piped form infers the accumulator type in the transform", () => {
	const state: State<number, { name: string; }> = State.make({ name: "Joe" });

	const assigned = pipe(
		state,
		State.assign("visits", (accumulator) => {
			expectTypeOf(accumulator).toEqualTypeOf<{ name: string; }>();

			return State.make(accumulator.name.length);
		}),
	);

	expectTypeOf(assigned).toEqualTypeOf<State<number, { name: string; } & { visits: number; }>>();
});

test("assign: a standalone mapper with an annotated transform accepts a concrete state", () => {
	const state: State<number, { name: string; }> = State.make({ name: "Joe" });
	const mapper = State.assign("visits", (): State<number, number> => State.make(1));

	const direct = mapper(state);

	expectTypeOf(direct).toEqualTypeOf<State<number, { name: string; } & { visits: number; }>>();

	const piped = pipe(state, mapper);

	expectTypeOf(piped).toEqualTypeOf<State<number, { name: string; } & { visits: number; }>>();
});

test("assign: colliding keys are rejected in both piped and direct calls", () => {
	const state: State<number, { name: string; }> = State.make({ name: "Joe" });
	const dynamicKey = String("name");
	const choiceKey = constTruthyBool() ? "name" : "visits";

	// @ts-expect-error — a key chosen at runtime may equal an existing field
	pipe(state, State.assign(dynamicKey, () => State.make(1)));
	// @ts-expect-error — a key chosen at runtime may equal an existing field
	State.assign(dynamicKey, () => State.make(1))(state);
	// @ts-expect-error — one alternative of the choice already exists
	pipe(state, State.assign(choiceKey, () => State.make(1)));
	// @ts-expect-error — one alternative of the choice already exists
	State.assign(choiceKey, () => State.make(1))(state);

	const numericState: State<number, { 1: string; }> = State.make({ 1: "one" });

	// @ts-expect-error — a stringified numeric key matches the numeric field
	pipe(numericState, State.assign("1", () => State.make(1)));
	// @ts-expect-error — a stringified numeric key matches the numeric field
	State.assign("1", () => State.make(1))(numericState);

	const allowed = pipe(state, State.assign("visits", () => State.make(1)));

	expectTypeOf(allowed).toEqualTypeOf<State<number, { name: string; } & { visits: number; }>>();
});

test("assign: a direct call with an annotated accumulator reads existing fields", () => {
	const state: State<number, { name: string; }> = State.make({ name: "Joe" });
	const step = State.assign("visits", (accumulator: { name: string; }) => State.make(accumulator.name.length));
	const direct = step(state);

	expectTypeOf(direct).toEqualTypeOf<State<number, { name: string; } & { visits: number; }>>();

	const piped = pipe(state, step);

	expectTypeOf(piped).toEqualTypeOf<State<number, { name: string; } & { visits: number; }>>();

	const fullerState: State<number, { name: string; age: number; }> = State.make({ name: "Joe", age: 42 });
	const colliding = State.assign("age", (accumulator: { name: string; }) => State.make(accumulator.name.length));

	// @ts-expect-error — the called state already has an age field
	colliding(fullerState);
	// @ts-expect-error — the piped state already has an age field
	pipe(fullerState, colliding);
});

test("assign: an unannotated direct call sees the opaque accumulator", () => {
	const state: State<number, { name: string; }> = State.make({ name: "Joe" });

	// @ts-expect-error — a direct call cannot infer the accumulator, so `accumulator` is `object` here
	State.assign("visits", (accumulator) => State.make(accumulator.name.length))(state);

	const piped = pipe(state, State.assign("visits", (accumulator) => State.make(accumulator.name.length)));

	expectTypeOf(piped).toEqualTypeOf<State<number, { name: string; } & { visits: number; }>>();
});

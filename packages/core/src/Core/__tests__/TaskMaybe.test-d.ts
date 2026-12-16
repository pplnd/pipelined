import { constTruthyBool } from "#test-utils";
import { expectTypeOf, test } from "vitest";
import { pipe } from "../../Composition/pipe.ts";
import { Maybe } from "../Maybe.ts";
import { Task } from "../Task.ts";

// untyped legacy thunk: the input contract for the tryCatch any-inference regression test
declare const untypedLegacy: () => any;

test("make: infers Task.Maybe variant types", async () => {
	const someTask = Task.Maybe.make.some(42);

	expectTypeOf(someTask).toEqualTypeOf<Task.Maybe<number>>();

	const noneTask = Task.Maybe.make.none<number>();

	expectTypeOf(noneTask).toEqualTypeOf<Task.Maybe<number>>();

	const res = await someTask();

	expectTypeOf(res).toEqualTypeOf<Maybe<number>>();
});

test("map & chain: propagates and transforms inner value", () => {
	const taskNum = Task.Maybe.make.some(42);

	const mapped = pipe(taskNum, Task.Maybe.map((n) => n.toString()));

	expectTypeOf(mapped).toEqualTypeOf<Task.Maybe<string>>();

	const chained = pipe(taskNum, Task.Maybe.chain((n) => Task.Maybe.make.some(n > 0)));

	expectTypeOf(chained).toEqualTypeOf<Task.Maybe<boolean>>();
});

test("filter: narrows type when passed a type guard refinement", () => {
	const isString = (val: unknown): val is string => typeof val === "string";
	const input: Task.Maybe<unknown> = Task.Maybe.make.some("hello");
	const narrowed = pipe(input, Task.Maybe.filter(isString));

	expectTypeOf(narrowed).toEqualTypeOf<Task.Maybe<string>>();
});

test("struct: combines record of Task.Maybes into single record", () => {
	const structured = Task.Maybe.struct({ a: Task.Maybe.make.some(1), b: Task.Maybe.make.some("foo") });

	expectTypeOf(structured).toEqualTypeOf<Task.Maybe<{ a: number; b: string; }>>();
});

test("assign & assignTo: accumulates pipeline object record correctly", () => {
	const bound = pipe(
		Task.Maybe.make.some(42),
		Task.Maybe.assignTo("a"),
		Task.Maybe.assign("b", ({ a }) => Task.Maybe.make.some(a.toString())),
	);

	expectTypeOf(bound).toEqualTypeOf<Task.Maybe<{ a: number; } & { b: string; }>>();
	expectTypeOf(bound).toMatchTypeOf<Task.Maybe<{ a: number; b: string; }>>();
});

test("negative: flags invalid transforms and non-Task.Maybe struct fields", () => {
	const task = Task.Maybe.make.some(42);

	// @ts-expect-error Map transform must be a function
	expectTypeOf(Task.Maybe.map(123)(task)).toBeFunction();

	// @ts-expect-error Chain transform must return a Task.Maybe
	expectTypeOf(Task.Maybe.chain((n: number) => n * 2)(task)).toBeFunction();

	// @ts-expect-error Struct field values must be Task.Maybe instances
	expectTypeOf(Task.Maybe.struct({ a: 123 })).toBeFunction();
});

test("from.nullable: strips null and undefined from the success channel", () => {
	expectTypeOf(Task.Maybe.from.nullable(null)).toEqualTypeOf<Task.Maybe<never>>();
});

test("to.Result: absent success channel stays never", () => {
	const result = Task.Maybe.to.Result(() => "missing")(Task.Maybe.make.none());

	expectTypeOf(result).toEqualTypeOf<Task.Result<"missing", never>>();
});

test("matchValue: infers the value channel from the task", () => {
	const task = constTruthyBool() ? Task.Maybe.make.some(42) : Task.Maybe.make.none<number>();

	const unified = Task.Maybe.matchValue(task, {
		some: (value) => {
			expectTypeOf(value).toEqualTypeOf<number>();

			return `got:${value}`;
		},
		none: () => "empty",
	});

	expectTypeOf(unified).toEqualTypeOf<Task<string>>();
});

test("matchValue: unifies distinct handler returns into one type", () => {
	const task = constTruthyBool() ? Task.Maybe.make.some(42) : Task.Maybe.make.none<number>();

	const code = Task.Maybe.matchValue(task, { some: (value) => value, none: () => 0 });

	expectTypeOf(code).toEqualTypeOf<Task<number>>();
});

test("match: pipe form unifies disjoint handler returns when one handler annotates the union", () => {
	const task: Task.Maybe<number> = constTruthyBool() ? Task.Maybe.make.some(42) : Task.Maybe.make.none<number>();

	const payload = pipe(task, Task.Maybe.match({ some: (value) => value, none: (): number | string => "empty" }));

	expectTypeOf(payload).toEqualTypeOf<Task<number | string>>();
});

test("match: curried pipe form unifies handler returns into one type", () => {
	const task: Task.Maybe<number> = constTruthyBool() ? Task.Maybe.make.some(42) : Task.Maybe.make.none<number>();

	const piped = pipe(task, Task.Maybe.match({ some: (v) => `got:${v}`, none: () => "empty" }));

	expectTypeOf(piped).toEqualTypeOf<Task<string>>();
});

test("matchValue: negative — requires every handler", () => {
	const task = constTruthyBool() ? Task.Maybe.make.some(42) : Task.Maybe.make.none<number>();

	// @ts-expect-error Missing 'some' handler in matchValue cases
	expectTypeOf(Task.Maybe.matchValue(task, { none: () => 0 })).toBeFunction();
});

test("matchValue: auto-unifies disjoint handler returns into their union", () => {
	const task = constTruthyBool() ? Task.Maybe.make.some(42) : Task.Maybe.make.none<number>();

	const out = Task.Maybe.matchValue(task, { some: (v) => v, none: () => "empty" });

	expectTypeOf(out).toEqualTypeOf<Task<number | string>>();
});

test("tryCatch: an any-returning thunk keeps the success channel as any, not unknown", () => {
	expectTypeOf(Task.Maybe.tryCatch(untypedLegacy)).toEqualTypeOf<Task.Maybe<any>>();
});

test("struct: accepts an interface-typed record of tasks", () => {
	interface Fields {
		readonly name: Task.Maybe<string>;
		readonly age: Task.Maybe<number>;
	}
	const fields: Fields = { name: Task.Maybe.make.some("a"), age: Task.Maybe.make.some(1) };

	expectTypeOf(Task.Maybe.struct(fields)).toEqualTypeOf<Task.Maybe<{ readonly name: string; readonly age: number; }>>();
});

test("struct: preserves the success type of optional task fields and rejects arrays", () => {
	interface Fields {
		readonly name: Task.Maybe<string>;
		readonly avatar?: Task.Maybe<string>;
	}
	const fields: Fields = { name: Task.Maybe.make.some("a") };

	expectTypeOf(Task.Maybe.struct(fields)).toEqualTypeOf<
		Task.Maybe<{ readonly name: string; readonly avatar?: string; }>
	>();

	// @ts-expect-error arrays are not records of tasks
	Task.Maybe.struct([Task.Maybe.make.some("a")]);
});

test("struct: marks required task fields that can be undefined as optional in the output", () => {
	const avatar: Task.Maybe<string> | undefined = constTruthyBool() ? Task.Maybe.make.some("url") : undefined;
	const structured = Task.Maybe.struct({ avatar, name: Task.Maybe.make.some("Alice") });

	expectTypeOf(structured).toEqualTypeOf<Task.Maybe<{ avatar?: string | undefined; name: string; }>>();
});

test("struct: accepts generic record wrappers, wrapped length fields, and rejects arrays", () => {
	const generic = <T extends Record<string, Task.Maybe<number>>>(fields: T) => Task.Maybe.struct(fields);
	const a: Task.Maybe<number> = constTruthyBool() ? Task.Maybe.make.some(1) : Task.Maybe.make.none();
	const b: Task.Maybe<number> = constTruthyBool() ? Task.Maybe.make.some(2) : Task.Maybe.make.none();
	const wrapped = generic({ a, b });

	expectTypeOf(wrapped).toEqualTypeOf<Task.Maybe<{ a: number; b: number; }>>();

	const withLength = Task.Maybe.struct({ length: Task.Maybe.make.some(1), name: Task.Maybe.make.some("x") });

	expectTypeOf(withLength).toEqualTypeOf<Task.Maybe<{ length: number; name: string; }>>();

	// @ts-expect-error arrays are not records of tasks
	Task.Maybe.struct([Task.Maybe.make.some(1)]);
	// @ts-expect-error unwrapped fields are rejected
	Task.Maybe.struct({ a: "raw" });
});

test("struct: validates numeric keys and disjoint union branches", () => {
	const numeric = Task.Maybe.struct({ name: Task.Maybe.make.some("Alice"), 42: Task.Maybe.make.some(7) });

	expectTypeOf(numeric).toEqualTypeOf<Task.Maybe<{ name: string; 42: number; }>>();

	type Disjoint = { readonly email: Task.Maybe<string>; } | { readonly age: Task.Maybe<number>; };
	const disjoint = constTruthyBool() ? { email: Task.Maybe.make.some("a") } : { age: Task.Maybe.make.some(42) };
	const disjointResult = Task.Maybe.struct(disjoint as Disjoint);

	expectTypeOf(disjointResult).toEqualTypeOf<Task.Maybe<{ readonly email: string; } | { readonly age: number; }>>();

	// @ts-expect-error numeric key must hold a Task.Maybe
	Task.Maybe.struct({ name: Task.Maybe.make.some("Alice"), 42: "raw" });
	// @ts-expect-error a union branch that is not a Task.Maybe record must be rejected
	Task.Maybe.struct(constTruthyBool() ? { email: Task.Maybe.make.some("a") } : { age: 42 } as const);
});

test("struct: a plain task contributes only its actual variant", () => {
	const item = Task.make(Maybe.make.none());

	expectTypeOf(Task.Maybe.struct({ item })).toEqualTypeOf<Task.Maybe<{ item: never; }>>();
});

test("match and getOrElse: async handlers yield resolved payloads", () => {
	const load = Task.Maybe.make.none();
	const handlers = { none: () => Promise.resolve("cached"), some: () => Promise.resolve("fresh") };

	expectTypeOf(pipe(load, Task.Maybe.match(handlers))).toEqualTypeOf<Task<string>>();
	expectTypeOf(Task.Maybe.matchValue(load, handlers)).toEqualTypeOf<Task<string>>();
	expectTypeOf(pipe(load, Task.Maybe.getOrElse(handlers.none))).toEqualTypeOf<Task<string>>();
});

test("assign: a key that can collide with the piped accumulator is rejected", () => {
	const base: Task.Maybe<{ name: string; }> = Task.Maybe.make.some({ name: "Joe" });
	const choiceKey = constTruthyBool() ? "name" : "visits";

	// @ts-expect-error — a key chosen at runtime may equal an existing field
	pipe(base, Task.Maybe.assign(String("name"), () => Task.Maybe.make.some(1)));
	// @ts-expect-error — one alternative of the choice already exists
	pipe(base, Task.Maybe.assign(choiceKey, () => Task.Maybe.make.some(1)));
	// @ts-expect-error — a stringified numeric key matches the numeric field
	pipe(Task.Maybe.make.some({ 1: "one" }), Task.Maybe.assign("1", () => Task.Maybe.make.some(1)));

	const allowed = pipe(base, Task.Maybe.assign("visits", () => Task.Maybe.make.some(1)));

	expectTypeOf(allowed).toEqualTypeOf<Task.Maybe<{ name: string; } & { visits: number; }>>();
});

test("match: mixed sync and async handlers resolve to one value type", () => {
	const task: Task.Maybe<number> = constTruthyBool() ? Task.Maybe.make.some(1) : Task.Maybe.make.none();
	const mixed = pipe(
		task,
		Task.Maybe.match({ some: async (value: number) => await Promise.resolve(value * 2), none: () => 0 }),
	);

	expectTypeOf(mixed).toEqualTypeOf<Task<number>>();
});

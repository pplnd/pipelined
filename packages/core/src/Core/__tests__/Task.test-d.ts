import { constTruthyBool } from "#test-utils";
import { expectTypeOf, test } from "vitest";
import { pipe } from "../../Composition/pipe.ts";
import { Arr } from "../../Data/Arr.ts";
import { Duration } from "../../Types/Duration.ts";
import { TimeoutPolicy } from "../../Types/TimeoutPolicy.ts";
import type { Deferred } from "../Deferred.ts";
import type { Maybe } from "../Maybe.ts";
import type { Result } from "../Result.ts";
import { Task } from "../Task.ts";
import type { Validation } from "../Validation.ts";

// untyped legacy thunk: the input contract for the tryCatch any-inference regression tests
declare const untypedLegacy: () => any;

test("make & from.sync: infers lazy infallible task return types", () => {
	const taskNum = Task.make(42);

	expectTypeOf(taskNum).toEqualTypeOf<Task<number>>();

	const syncTask = Task.from.sync(() => "hello");

	expectTypeOf(syncTask).toEqualTypeOf<Task<string>>();
});

test("tryCatch: wraps promise factory into infallible task via fallback", () => {
	const safeTask = Task.tryCatch(() => Promise.resolve(42), { onError: (_error: unknown) => 0 });

	expectTypeOf(safeTask).toEqualTypeOf<Task<number>>();

	const widenedTask = Task.tryCatch(() => Promise.resolve(42), { onError: (_error: unknown) => "fallback" });

	expectTypeOf(widenedTask).toEqualTypeOf<Task<number | string>>();
});

test("tryCatch: an any-returning thunk keeps the success channel as any, not unknown", () => {
	expectTypeOf(Task.tryCatch(untypedLegacy, { onError: (_error: unknown) => 0 })).toEqualTypeOf<Task<any>>();
});

test("map & apply: transforms encapsulated values and applies function tasks", () => {
	const taskNum = Task.make(42);
	const mapped = pipe(taskNum, Task.map((n) => n.toString()));

	expectTypeOf(mapped).toEqualTypeOf<Task<string>>();

	const taskFn = Task.make((n: number) => n > 0);
	const applied = pipe(taskFn, Task.apply(taskNum));

	expectTypeOf(applied).toEqualTypeOf<Task<boolean>>();
});

test("chain: sequences asynchronous computations", () => {
	const taskNum = Task.make(42);
	const chained = pipe(taskNum, Task.chain((n) => Task.make(n > 0)));

	expectTypeOf(chained).toEqualTypeOf<Task<boolean>>();
});

test("tap & delay: passes value through unchanged", () => {
	const taskNum = Task.make(42);
	const tapped = pipe(taskNum, Task.tap((_n) => {}));

	expectTypeOf(tapped).toEqualTypeOf<Task<number>>();

	const delayed = pipe(taskNum, Task.delay(Duration.milliseconds(100)));

	expectTypeOf(delayed).toEqualTypeOf<Task<number>>();
});

test("repeat & poll: loops task execution according to policy or predicate", () => {
	const taskNum = Task.make(42);
	const repeated = pipe(taskNum, Task.repeat({ times: 3 }));

	expectTypeOf(repeated).toEqualTypeOf<Task<readonly number[]>>();

	const polled = pipe(taskNum, Task.poll({ until: (n) => n === 42 }));

	expectTypeOf(polled).toEqualTypeOf<Task<number>>();
});

test("all & race: preserve element types and execute multiple tasks", () => {
	const taskA = Task.make(1);
	const taskB = Task.make("hello");

	const allTask = Task.all([taskA, taskB]);

	expectTypeOf(allTask).toEqualTypeOf<Task<[number, string]>>();

	const raceTask = Task.race([taskA, Task.make(2)]);

	expectTypeOf(raceTask).toEqualTypeOf<Task<number>>();

	const mixedRace = Task.race([taskA, taskB]);

	expectTypeOf(mixedRace).toEqualTypeOf<Task<number | string>>();
});

test("timeout: converts task into fallible result channel with typed error", () => {
	const taskNum = Task.make(42);
	const timed = pipe(
		taskNum,
		Task.timeout(TimeoutPolicy.after({ duration: Duration.seconds(1), onTimeout: () => "timed_out" as const })),
	);

	expectTypeOf(timed).toEqualTypeOf<Task<Result<"timed_out", number>>>();
});

test("assign & assignTo: accumulates pipeline object record correctly", () => {
	const bound = pipe(Task.make(42), Task.assignTo("a"), Task.assign("b", ({ a }) => Task.make(a.toString())));

	expectTypeOf(bound).toEqualTypeOf<Task<{ a: number; } & { b: string; }>>();
	expectTypeOf(bound).toMatchTypeOf<Task<{ a: number; b: string; }>>();
});

test("assign: appends new keys only — existing keys and primitive accumulators are rejected", () => {
	const bound = pipe(Task.make(42), Task.assignTo("a"), Task.assign("b", ({ a }) => Task.make(a + 1)));

	expectTypeOf(bound).toEqualTypeOf<Task<{ a: number; } & { b: number; }>>();

	// @ts-expect-error — "a" already exists on the accumulator; use map to update a field
	const updated = pipe(Task.make({ a: 1 }), Task.assign("a", () => Task.make(2)));

	expectTypeOf(updated).toBeObject();

	// @ts-expect-error — the accumulator must be an object, not a primitive
	expectTypeOf(Task.assign("label", (n: number) => Task.make(n))).toBeFunction();
});

test("memoize: preserves return type while caching result", () => {
	const memoized = Task.memoize(Task.make(42));

	expectTypeOf(memoized).toEqualTypeOf<Task<number>>();
});

test("withProgress & withLabel: attaches metadata and progress reporters", () => {
	const taskNum = Task.make(42);
	const progressTask = pipe(
		taskNum,
		Task.withProgress((ratio) => {
			expectTypeOf(ratio).toEqualTypeOf<number>();
		}),
	);

	expectTypeOf(progressTask).toEqualTypeOf<Task<number>>();

	const labeled = pipe(taskNum, Task.withLabel("syncJob"));

	expectTypeOf(labeled).toEqualTypeOf<Task.LabeledTask<"syncJob", number>>();
	expectTypeOf(labeled.label).toEqualTypeOf<"syncJob">();
});

test("run & abortable: execution dispatch and cancellable handle generation", () => {
	const taskNum = Task.make(42);
	const def = pipe(taskNum, Task.run());

	expectTypeOf(def).toEqualTypeOf<Deferred<number>>();

	const controller = new AbortController();
	const defWithSig = pipe(taskNum, Task.run(controller.signal));

	expectTypeOf(defWithSig).toEqualTypeOf<Deferred<number>>();

	const { task, abort } = Task.abortable((_signal) => Promise.resolve(42));

	expectTypeOf(task).toEqualTypeOf<Task<number>>();
	expectTypeOf(abort).toEqualTypeOf<() => void>();
});

test("namespace aliases: equivalence with specialized core types", () => {
	expectTypeOf<Task.Result<string, number>>().toEqualTypeOf<Task<Result<string, number>>>();
	expectTypeOf<Task.Maybe<string>>().toEqualTypeOf<Task<Maybe<string>>>();
	expectTypeOf<Task.Validation<string, number>>().toEqualTypeOf<Task<Validation<string, number>>>();
});

test("negative: disallows fallible primitives and invalid signatures", () => {
	const taskNum = Task.make(42);

	// @ts-expect-error Task is infallible and strictly does not expose a 'fail' constructor
	expectTypeOf(Task.fail).toBeUndefined();

	// @ts-expect-error Task.map requires a function
	expectTypeOf(Task.map(123)(taskNum)).toBeFunction();

	// @ts-expect-error Task.chain transform must return a Task
	expectTypeOf(Task.chain((n: number) => n * 2)(taskNum)).toBeFunction();

	// @ts-expect-error Task.make requires a value argument
	expectTypeOf(Task.make()).toBeFunction();

	// @ts-expect-error Task.timeout requires duration and onTimeout
	expectTypeOf(Task.timeout(TimeoutPolicy.after({ duration: Duration.seconds(1) }))).toBeFunction();

	// @ts-expect-error Task.repeat requires times
	expectTypeOf(Task.repeat({})).toBeFunction();
});

test("race: requires a non-empty task list", () => {
	// @ts-expect-error — an empty race has no value to settle with
	Task.race([]);

	expectTypeOf(Task.race([Task.make(1)])).toEqualTypeOf<Task<number>>();
});

test("race: keeps the element type for a list narrowed by Arr.is.nonEmpty", () => {
	const candidates: Task<number>[] = [Task.make(1)];

	if (!Arr.is.nonEmpty(candidates)) {
		throw new Error("expected a non-empty task list");
	}

	expectTypeOf(Task.race(candidates)).toEqualTypeOf<Task<number>>();
});

test("make and map: report the awaited value the consumer receives", () => {
	expectTypeOf(Task.make(Promise.resolve(1))).toEqualTypeOf<Task<number>>();
	expectTypeOf(Task.from.sync(() => Promise.resolve(1))).toEqualTypeOf<Task<number>>();
	// oxlint-disable-next-line require-await -- an async mapper is the assimilation case under test
	expectTypeOf(pipe(Task.make(1), Task.map(async (n) => n + 1))).toEqualTypeOf<Task<number>>();
	expectTypeOf(Task.make(1)).toEqualTypeOf<Task<number>>();
});

test("assignTo: one call writes one key, so a runtime choice yields a union", () => {
	const key = constTruthyBool() ? "sku" : "code";
	const chosen = pipe(Task.make(1), Task.assignTo(key));

	expectTypeOf(chosen).toEqualTypeOf<Task<{ sku: number; } | { code: number; }>>();
	expectTypeOf(pipe(Task.make(1), Task.assignTo("sku"))).toEqualTypeOf<Task<{ sku: number; }>>();

	// A promise inside an Ok payload is not assimilated by native promise resolution.
	expectTypeOf(Task.Result.make.ok(Promise.resolve(42))).toEqualTypeOf<Task.Result<never, Promise<number>>>();
});

test("tryCatch: fallback promises resolve before mapping", () => {
	const load = Task.tryCatch(() => Promise.resolve(1), { onError: () => Promise.resolve("cached") });

	expectTypeOf(load).toEqualTypeOf<Task<number | string>>();
});

test("assign: a key that can collide with the piped accumulator is rejected", () => {
	const base: Task<{ name: string; }> = Task.make({ name: "Joe" });
	const choiceKey = constTruthyBool() ? "name" : "visits";

	// @ts-expect-error — a key chosen at runtime may equal an existing field
	pipe(base, Task.assign(String("name"), () => Task.make(1)));
	// @ts-expect-error — one alternative of the choice already exists
	pipe(base, Task.assign(choiceKey, () => Task.make(1)));
	// @ts-expect-error — a stringified numeric key matches the numeric field
	pipe(Task.make({ 1: "one" }), Task.assign("1", () => Task.make(1)));

	const allowed = pipe(base, Task.assign("visits", () => Task.make(1)));

	expectTypeOf(allowed).toEqualTypeOf<Task<{ name: string; } & { visits: number; }>>();
});

test("map, chain, and tap: an annotated callback preserves the task's value type", () => {
	const taskNum = Task.make(1);

	const mapped = pipe(taskNum, Task.map((value: unknown) => String(value)));

	expectTypeOf(mapped).toEqualTypeOf<Task<string>>();

	const chained = pipe(taskNum, Task.chain((value: unknown) => Task.make(String(value))));

	expectTypeOf(chained).toEqualTypeOf<Task<string>>();

	const tapped = pipe(taskNum, Task.tap((value: unknown) => void value));

	expectTypeOf(tapped).toEqualTypeOf<Task<number>>();
});

test("map, chain, and tap: accept a union of differently-typed tasks", () => {
	const numberTask: Task<number> = Task.make(1);
	const stringTask: Task<string> = Task.make("a");
	const union: Task<number> | Task<string> = constTruthyBool() ? numberTask : stringTask;

	const mapped = pipe(union, Task.map((value) => String(value)));

	expectTypeOf(mapped).toEqualTypeOf<Task<string>>();

	const chained = pipe(union, Task.chain((value) => Task.make(String(value))));

	expectTypeOf(chained).toEqualTypeOf<Task<string>>();

	const tapped = pipe(
		union,
		Task.tap((value) => {
			expectTypeOf(value).toEqualTypeOf<number | string>();
		}),
	);

	expectTypeOf(tapped).toEqualTypeOf<Task<number | string>>();
});

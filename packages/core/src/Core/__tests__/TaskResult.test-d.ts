import { constTruthyBool } from "#test-utils";
import { expectTypeOf, test } from "vitest";
import { pipe } from "../../Composition/pipe.ts";
import { Duration } from "../../Types/Duration.ts";
import { RetryPolicy } from "../../Types/RetryPolicy.ts";
import { TimeoutPolicy } from "../../Types/TimeoutPolicy.ts";
import { Aborted } from "../Aborted.ts";
import { Maybe } from "../Maybe.ts";
import type { Predicate } from "../Predicate.ts";
import { Result } from "../Result.ts";
import { Task } from "../Task.ts";

test("timeout: preserves domain and timeout error types", () => {
	const source: Task.Result<"source", number> = Task.Result.make.err("source");
	const timed = pipe(
		source,
		Task.Result.timeout(TimeoutPolicy.after({ duration: Duration.seconds(1), onTimeout: () => "deadline" as const })),
	);

	expectTypeOf(timed).toEqualTypeOf<Task.Result<"source" | "deadline", number>>();
});

test("from.Task: lifts infallible Task into Task.Result with never error", () => {
	const plain = Task.make(42);
	const lifted = Task.Result.from.Task(plain);

	expectTypeOf(lifted).toEqualTypeOf<Task.Result<never, number>>();
});

test("all: infers heterogeneous error unions and tuple value types", () => {
	const t1 = Task.Result.make.ok(42);
	const t2: Task.Result<"err", string> = Task.Result.make.err("err");

	const allTask = Task.Result.all([t1, t2]);

	expectTypeOf(allTask).toEqualTypeOf<Task.Result<"err" | Aborted, [number, string]>>();
});

test("make: infers precise variant types for Ok and Err tasks", () => {
	const okTask = Task.Result.make.ok(42);

	expectTypeOf(okTask).toEqualTypeOf<Task.Result<never, number>>();

	const errTask = Task.Result.make.err("failed");

	expectTypeOf(errTask).toEqualTypeOf<Task.Result<"failed", never>>();
});

test("map / mapError: preserves natural union and propagates channel types", () => {
	const naturalUnion: Task.Result<string, number> = constTruthyBool()
		? Task.Result.make.ok(42)
		: Task.Result.make.err("err");

	const mapped = pipe(naturalUnion, Task.Result.map((n) => n.toString()));

	expectTypeOf(mapped).toEqualTypeOf<Task.Result<string, string>>();

	const mappedErr = pipe(naturalUnion, Task.Result.mapError((err) => err.length));

	expectTypeOf(mappedErr).toEqualTypeOf<Task.Result<number, number>>();
});

test("chain: unifies error channels across asynchronous pipelines", () => {
	const naturalUnion: Task.Result<"ERR_A", number> = constTruthyBool()
		? Task.Result.make.ok(42)
		: Task.Result.make.err("ERR_A");

	const chained = pipe(
		naturalUnion,
		Task.Result.chain((n) => (n > 0 ? Task.Result.make.ok(n.toString()) : Task.Result.make.err("ERR_B" as const))),
	);

	expectTypeOf(chained).toEqualTypeOf<Task.Result<"ERR_A" | "ERR_B", string>>();
});

test("tap & tapError: preserve channel types through side effects", () => {
	const naturalUnion: Task.Result<"ERR", number> = constTruthyBool()
		? Task.Result.make.ok(42)
		: Task.Result.make.err("ERR");

	const tapped = pipe(naturalUnion, Task.Result.tap((_n) => {}));

	expectTypeOf(tapped).toEqualTypeOf<Task.Result<"ERR", number>>();

	const tappedErr = pipe(naturalUnion, Task.Result.tapError((_e) => {}));

	expectTypeOf(tappedErr).toEqualTypeOf<Task.Result<"ERR", number>>();
});

test("apply: widens error types across independent parallel evaluations", async () => {
	const fnResult: Task.Result<"ERR_FN", (n: number) => string> = constTruthyBool()
		? Task.Result.make.ok((n: number) => String(n))
		: Task.Result.make.err("ERR_FN");
	const argResult: Task.Result<"ERR_ARG", number> = constTruthyBool()
		? Task.Result.make.ok(123)
		: Task.Result.make.err("ERR_ARG");

	const applied = pipe(fnResult, Task.Result.apply(argResult));

	expectTypeOf(applied).toEqualTypeOf<Task.Result<"ERR_FN" | "ERR_ARG", string>>();

	const res = await applied();

	expectTypeOf(res).toEqualTypeOf<Result<"ERR_FN" | "ERR_ARG", string>>();
});

test("struct: preserves heterogeneous error unions and object shapes", () => {
	const taskA: Task.Result<"ERR_A", number> = constTruthyBool() ? Task.Result.make.ok(1) : Task.Result.make.err("ERR_A");
	const taskB: Task.Result<"ERR_B", string> = constTruthyBool()
		? Task.Result.make.ok("foo")
		: Task.Result.make.err("ERR_B");

	const structured = Task.Result.struct({ a: taskA, b: taskB });

	expectTypeOf(structured).toEqualTypeOf<Task.Result<"ERR_A" | "ERR_B" | Aborted, { a: number; b: string; }>>();
});

test("assign & assignTo: accumulates pipeline object record correctly", () => {
	const taskA: Task.Result<"ERR_A", number> = constTruthyBool() ? Task.Result.make.ok(1) : Task.Result.make.err("ERR_A");

	const bound = pipe(
		taskA,
		Task.Result.assignTo("a"),
		Task.Result.assign(
			"b",
			({ a }) => a > 0 ? Task.Result.make.ok(a.toString()) : Task.Result.make.err("ERR_B" as const),
		),
	);

	expectTypeOf(bound).toEqualTypeOf<Task.Result<"ERR_A" | "ERR_B", { a: number; } & { b: string; }>>();
	expectTypeOf(bound).toMatchTypeOf<Task.Result<"ERR_A" | "ERR_B", { a: number; b: string; }>>();
});

test("ensure: narrows type when passed a type guard refinement", () => {
	const isString = (val: unknown): val is string => typeof val === "string";
	const input: Task.Result<"ERR_INIT", unknown> = constTruthyBool()
		? Task.Result.make.ok("hello")
		: Task.Result.make.err("ERR_INIT");

	const ensured = pipe(input, Task.Result.ensure(isString, () => "NOT_STRING" as const));

	expectTypeOf(ensured).toEqualTypeOf<Task.Result<"ERR_INIT" | "NOT_STRING", string>>();
});

test("retry: preserves error and value channels with optional onRetry and when", () => {
	const policy = RetryPolicy.constant<"MY_ERR">({
		attempts: 3,
		delay: Duration.seconds(1),
		when: (_err) => true,
		onRetry: (event) => {
			expectTypeOf(event.attempt).toEqualTypeOf<number>();
			expectTypeOf(event.delay).toEqualTypeOf<Duration>();
			expectTypeOf(event.error).toEqualTypeOf<"MY_ERR">();
		},
	});
	const task: Task.Result<"MY_ERR", number> = constTruthyBool()
		? Task.Result.make.ok(42)
		: Task.Result.make.err("MY_ERR");

	const retried = pipe(task, Task.Result.retry(policy));

	expectTypeOf(retried).toEqualTypeOf<Task.Result<"MY_ERR", number>>();
});

test("empty collections: preserve the aborted-only error channel", () => {
	expectTypeOf(Task.Result.all([])).toEqualTypeOf<Task.Result<Aborted, []>>();
	expectTypeOf(Task.Result.struct({})).toEqualTypeOf<Task.Result<Aborted, {}>>();
});

test("negative: flags invalid transforms and non-Task.Result struct fields", () => {
	const task = Task.Result.make.ok(42);

	// @ts-expect-error Map transform must be a function
	expectTypeOf(Task.Result.map(123)(task)).toBeFunction();

	// @ts-expect-error Chain transform must return a Task.Result
	expectTypeOf(Task.Result.chain((n: number) => n * 2)(task)).toBeFunction();

	// @ts-expect-error Struct field values must be Task.Result instances
	expectTypeOf(Task.Result.struct({ a: 123 })).toBeFunction();

	// @ts-expect-error retry expects exactly 1 argument (policy) without legacy 2nd options argument
	Task.Result.retry(RetryPolicy.constant({ attempts: 3, delay: Duration.seconds(1) }), { when: () => true });
});

test("from.nullable: strips null and undefined from the success channel", () => {
	expectTypeOf(Task.Result.from.nullable(() => "missing")(null)).toEqualTypeOf<Task.Result<"missing", never>>();
});

test("timeout: preserves literal timeout errors", () => {
	const task = pipe(
		Task.Result.make.ok(1),
		Task.Result.timeout(TimeoutPolicy.after({ duration: Duration.seconds(1), onTimeout: () => "timeout" })),
	);

	expectTypeOf(task).toEqualTypeOf<Task.Result<"timeout", number>>();
});

test("recover: infallible fallback clears the error channel", () => {
	const task: Task.Result<"err", number> = constTruthyBool() ? Task.Result.make.ok(1) : Task.Result.make.err("err");
	const recovered = pipe(task, Task.Result.recover(() => Task.Result.make.ok("fallback")));

	expectTypeOf(recovered).toEqualTypeOf<Task.Result<never, number | string>>();
});

test("poll: preserves both channels and types the predicate with the success value", () => {
	const task: Task.Result<"offline", number> = constTruthyBool()
		? Task.Result.make.ok(1)
		: Task.Result.make.err("offline");
	const polled = pipe(
		task,
		Task.Result.poll({
			until: (value) => {
				expectTypeOf(value).toEqualTypeOf<number>();

				return value > 0;
			},
		}),
	);

	expectTypeOf(polled).toEqualTypeOf<Task.Result<"offline", number>>();
});

test("paginate: infers item and cursor channels and adds Aborted", () => {
	type Issue = { readonly id: string; };
	const loadPage = (
		cursor: Maybe<number>,
	): Task.Result<"offline", { readonly items: readonly Issue[]; readonly next: Maybe<number>; }> =>
		Task.Result.make.ok({ items: [], next: cursor });

	const paged = Task.Result.paginate(loadPage);

	expectTypeOf(paged).toEqualTypeOf<Task.Result<"offline" | Aborted, readonly Issue[]>>();
});

test("paginate: negative — a page must carry an items array", () => {
	expectTypeOf(
		// @ts-expect-error a page has to carry an `items` array
		Task.Result.paginate((_cursor: Maybe<string>) =>
			Task.from.sync(() => Result.make.ok({ next: Maybe.make.some("a") }))
		),
	).toBeFunction();
});

test("retry: an annotated policy sees the task's exact error union", () => {
	type LoadError = "offline" | "timeout";
	const policy: RetryPolicy<LoadError> = {
		attempts: 3,
		getDelay: () => Duration.milliseconds(10),
		when: (error) => {
			expectTypeOf(error).toEqualTypeOf<LoadError>();

			return error === "offline";
		},
	};
	const task = Task.Result.tryCatch(() => Promise.resolve("data"), {
		onError: () => (constTruthyBool() ? "offline" : "timeout"),
	});

	expectTypeOf(Task.Result.retry(policy)(task)).toBeFunction();
});

test("retry: a policy typed narrower than the task's union is rejected", () => {
	const narrowPolicy: RetryPolicy<"offline"> = { attempts: 3, getDelay: () => Duration.milliseconds(10) };
	const task = Task.Result.tryCatch(() => Promise.resolve("data"), {
		onError: () => (constTruthyBool() ? "offline" : "timeout"),
	});

	// @ts-expect-error the policy must cover the task's whole error union
	expectTypeOf(Task.Result.retry(narrowPolicy)(task)).toBeFunction();
});

test("any: infers the per-position error tuple and the union of value channels", () => {
	const t1: Task.Result<"offline", number> = constTruthyBool()
		? Task.Result.make.ok(1)
		: Task.Result.make.err("offline");
	const t2: Task.Result<"timeout", string> = constTruthyBool()
		? Task.Result.make.ok("v")
		: Task.Result.make.err("timeout");

	const hedged = Task.Result.any([t1, t2]);

	expectTypeOf(hedged).toEqualTypeOf<Task.Result<readonly ["offline", "timeout"] | Aborted, number | string>>();
});

test("any: empty input keeps the tuple error channel with no value", () => {
	expectTypeOf(Task.Result.any([])).toEqualTypeOf<Task.Result<readonly [] | Aborted, never>>();
});

test("any: negative — elements must be Task.Result tasks", () => {
	// @ts-expect-error any expects Task.Result elements
	expectTypeOf(Task.Result.any([123])).toBeFunction();
});

test("poll: accepts combinator-built Predicate values", () => {
	const task: Task.Result<"offline", number> = constTruthyBool()
		? Task.Result.make.ok(1)
		: Task.Result.make.err("offline");
	const ready: Predicate<number> = (value) => value > 0;
	const polled = pipe(task, Task.Result.poll({ until: ready }));

	expectTypeOf(polled).toEqualTypeOf<Task.Result<"offline", number>>();
});

test("matchValue: infers payload channels from the task", () => {
	const task = constTruthyBool() ? Task.Result.make.ok(42) : Task.Result.make.err("ERR_A");

	const unified = Task.Result.matchValue(task, {
		ok: (value) => {
			expectTypeOf(value).toEqualTypeOf<number>();

			return `ok:${value}`;
		},
		err: (error) => {
			expectTypeOf(error).toEqualTypeOf<"ERR_A">();

			return `err:${error}`;
		},
	});

	expectTypeOf(unified).toEqualTypeOf<Task<string>>();
});

test("matchValue: unifies distinct handler returns into one type", () => {
	const task = constTruthyBool() ? Task.Result.make.ok(42) : Task.Result.make.err("ERR_A");

	const code = Task.Result.matchValue(task, { ok: (value) => value, err: (error) => error.length });

	expectTypeOf(code).toEqualTypeOf<Task<number>>();
});

test("match: pipe form unifies disjoint handler returns when one handler annotates the union", () => {
	const task: Task.Result<"ERR_A", number> = constTruthyBool() ? Task.Result.make.ok(42) : Task.Result.make.err("ERR_A");

	const payload = pipe(task, Task.Result.match({ ok: (value): number | "ERR_A" => value, err: (error) => error }));

	expectTypeOf(payload).toEqualTypeOf<Task<number | string>>();
});

test("match: curried pipe form unifies handler returns into one type", () => {
	const task: Task.Result<"ERR_A", number> = constTruthyBool() ? Task.Result.make.ok(42) : Task.Result.make.err("ERR_A");

	const piped = pipe(task, Task.Result.match({ ok: (v) => `ok:${v}`, err: (e) => `err:${e}` }));

	expectTypeOf(piped).toEqualTypeOf<Task<string>>();
});

test("matchValue: negative — requires every handler", () => {
	const task = constTruthyBool() ? Task.Result.make.ok(42) : Task.Result.make.err("ERR_A");

	// @ts-expect-error Missing 'err' handler in matchValue cases
	expectTypeOf(Task.Result.matchValue(task, { ok: () => 0 })).toBeFunction();
});

test("matchValue: auto-unifies disjoint handler returns into their union", () => {
	const task = constTruthyBool() ? Task.Result.make.ok(42) : Task.Result.make.err("ERR_A");

	const out = Task.Result.matchValue(task, { ok: (v) => v, err: (e) => e });

	expectTypeOf(out).toEqualTypeOf<Task<number | string>>();
});

test("struct: accepts an interface-typed record of tasks", () => {
	interface Fields {
		readonly name: Task.Result<string, string>;
		readonly age: Task.Result<string, number>;
	}
	const fields: Fields = { name: Task.Result.make.ok("a"), age: Task.Result.make.ok(1) };

	expectTypeOf(Task.Result.struct(fields)).toEqualTypeOf<
		Task.Result<string | Aborted, { readonly name: string; readonly age: number; }>
	>();
});

test("struct: preserves the success type of optional task fields, omitted or present", () => {
	interface Fields {
		readonly name: Task.Result<string, string>;
		readonly avatar?: Task.Result<string, string>;
	}
	const fields: Fields = { name: Task.Result.make.ok("a") };
	const structured = Task.Result.struct(fields);

	expectTypeOf(structured).toEqualTypeOf<
		Task.Result<string | Aborted, { readonly name: string; readonly avatar?: string; }>
	>();

	// @ts-expect-error arrays are not records of tasks
	Task.Result.struct([Task.Result.make.ok("a")]);
});

test("struct: marks required task fields that can be undefined as optional in the output", () => {
	const avatar: Task.Result<string, string> | undefined = constTruthyBool() ? Task.Result.make.ok("url") : undefined;
	const structured = Task.Result.struct({ avatar, name: Task.Result.make.ok("Alice") });

	expectTypeOf(structured).toEqualTypeOf<
		Task.Result<string | Aborted, { avatar?: string | undefined; name: string; }>
	>();
});

test("struct: union record inputs keep branch-specific values and errors", () => {
	type Disjoint = { readonly email: Task.Result<"bad-email", string>; } | {
		readonly age: Task.Result<"bad-age", number>;
	};
	const disjoint: Disjoint = constTruthyBool()
		? { email: Task.Result.make.ok("a@b.c") }
		: { age: Task.Result.make.ok(42) };
	const disjointResult = Task.Result.struct(disjoint);

	expectTypeOf(disjointResult).toEqualTypeOf<
		Task.Result<"bad-email" | "bad-age" | Aborted, { readonly email: string; } | { readonly age: number; }>
	>();

	type Shared = { readonly shared: Task.Result<"bad", string>; readonly email: Task.Result<"bad-email", string>; } | {
		readonly shared: Task.Result<"bad", string>;
		readonly age: Task.Result<"bad-age", number>;
	};
	const shared: Shared = constTruthyBool()
		? { shared: Task.Result.make.ok("s"), email: Task.Result.make.ok("e") }
		: { shared: Task.Result.make.ok("s"), age: Task.Result.make.ok(1) };
	const sharedResult = Task.Result.struct(shared);

	expectTypeOf(sharedResult).toEqualTypeOf<
		Task.Result<
			"bad" | "bad-email" | "bad-age" | Aborted,
			{ readonly shared: string; readonly email: string; } | { readonly shared: string; readonly age: number; }
		>
	>();
});

test("struct: accepts generic record wrappers, wrapped length fields, and rejects arrays", () => {
	const generic = <T extends Record<string, Task.Result<string, number>>>(fields: T) => Task.Result.struct(fields);
	const a: Task.Result<string, number> = constTruthyBool() ? Task.Result.make.ok(1) : Task.Result.make.err("e");
	const b: Task.Result<string, number> = constTruthyBool() ? Task.Result.make.ok(2) : Task.Result.make.err("e");
	const wrapped = generic({ a, b });

	expectTypeOf(wrapped).toEqualTypeOf<Task.Result<string | Aborted, { a: number; b: number; }>>();

	const withLength = Task.Result.struct({ length: Task.Result.make.ok(1), name: Task.Result.make.ok("x") });

	expectTypeOf(withLength).toEqualTypeOf<Task.Result<Aborted, { length: number; name: string; }>>();

	// @ts-expect-error arrays are not records of tasks
	Task.Result.struct([Task.Result.make.ok(1)]);
	// @ts-expect-error unwrapped fields are rejected
	Task.Result.struct({ a: "raw" });
});

test("chain: infers union-returning callbacks and preserves the task shape", () => {
	const a: Task.Result<"offline", number> = Task.Result.make.ok(1);
	const b: Task.Result<"missing", string> = Task.Result.make.err("missing");
	const c: Task.Result<"denied", number> = Task.Result.make.err("denied");

	const chained = pipe(Task.Result.make.ok(1), Task.Result.chain((n) => constTruthyBool() ? (n > 0 ? a : b) : c));

	expectTypeOf(chained).toEqualTypeOf<Task.Result<"offline" | "missing" | "denied", number | string>>();

	const declared: (n: number) => Task.Result<"x", number> | Task.Result<"y", string> = (n) =>
		constTruthyBool() ? Task.Result.make.ok(n) : Task.Result.make.err("y" as const);
	const declaredChained = pipe(Task.Result.make.ok(1), Task.Result.chain(declared));

	expectTypeOf(declaredChained).toEqualTypeOf<Task.Result<"x" | "y", number | string>>();
});

test("struct: validates numeric keys and disjoint union branches", () => {
	const numeric = Task.Result.struct({ name: Task.Result.make.ok("Alice"), 42: Task.Result.make.ok(7) });

	expectTypeOf(numeric).toEqualTypeOf<Task.Result<Aborted, { name: string; 42: number; }>>();

	const emailTask: Task.Result<"bad-email", string> = constTruthyBool()
		? Task.Result.make.ok("a@b.c")
		: Task.Result.make.err("bad-email");
	const ageTask: Task.Result<"bad-age", number> = constTruthyBool()
		? Task.Result.make.ok(42)
		: Task.Result.make.err("bad-age");
	const emailRecord: { readonly email: Task.Result<"bad-email", string>; } = { email: emailTask };
	const ageRecord: { readonly age: Task.Result<"bad-age", number>; } = { age: ageTask };
	const disjoint = constTruthyBool() ? emailRecord : ageRecord;
	const disjointResult = Task.Result.struct(disjoint);

	expectTypeOf(disjointResult).toEqualTypeOf<
		Task.Result<"bad-email" | "bad-age" | Aborted, { readonly email: string; } | { readonly age: number; }>
	>();

	// @ts-expect-error numeric key must hold a Task.Result
	Task.Result.struct({ name: Task.Result.make.ok("Alice"), 42: "raw" });
	// @ts-expect-error a union branch that is not a Task.Result record must be rejected
	Task.Result.struct(constTruthyBool() ? { email: Task.Result.make.ok("a") } : { age: 42 } as const);
});

test("chain and collections: plain tasks preserve the selected Result branch", () => {
	const ok = Task.from.sync(() => Result.make.ok(12));
	const err = Task.make(Result.make.err("offline"));
	const source = constTruthyBool() ? Task.Result.make.ok("sku") : Task.Result.make.err("invalid");

	expectTypeOf(pipe(source, Task.Result.chain((sku) => Task.make(Result.make.ok(sku.length))))).toEqualTypeOf<
		Task.Result<"invalid", number>
	>();
	expectTypeOf(pipe(source, Task.Result.chain(() => ok))).toEqualTypeOf<Task.Result<"invalid", number>>();
	expectTypeOf(pipe(source, Task.Result.chain(() => err))).toEqualTypeOf<Task.Result<"invalid" | "offline", never>>();
	expectTypeOf(Task.Result.all([ok, err])).toEqualTypeOf<Task.Result<"offline" | Aborted, [number, never]>>();
	expectTypeOf(Task.Result.any([ok, err])).toEqualTypeOf<Task.Result<readonly [never, "offline"] | Aborted, number>>();
	expectTypeOf(Task.Result.allSettled([ok, err])).toEqualTypeOf<Task<[Result.Ok<number>, Result.Err<"offline">]>>();
	expectTypeOf(Task.Result.struct({ price: ok, tax: err })).toEqualTypeOf<
		Task.Result<"offline" | Aborted, { price: number; tax: never; }>
	>();
});

test("match and getOrElse: async handlers yield resolved payloads", () => {
	const load = Task.Result.make.err("offline");
	const handlers = { err: () => Promise.resolve("cached"), ok: () => Promise.resolve("fresh") };

	expectTypeOf(pipe(load, Task.Result.match(handlers))).toEqualTypeOf<Task<string>>();
	expectTypeOf(Task.Result.matchValue(load, handlers)).toEqualTypeOf<Task<string>>();
	expectTypeOf(pipe(load, Task.Result.getOrElse(handlers.err))).toEqualTypeOf<Task<string>>();
});

test("assign: a key that can collide with the piped accumulator is rejected", () => {
	const base: Task.Result<never, { name: string; }> = Task.Result.make.ok({ name: "Joe" });
	const choiceKey = constTruthyBool() ? "name" : "visits";

	// @ts-expect-error — a key chosen at runtime may equal an existing field
	pipe(base, Task.Result.assign(String("name"), () => Task.Result.make.ok(1)));
	// @ts-expect-error — one alternative of the choice already exists
	pipe(base, Task.Result.assign(choiceKey, () => Task.Result.make.ok(1)));
	// @ts-expect-error — a stringified numeric key matches the numeric field
	pipe(Task.Result.make.ok({ 1: "one" }), Task.Result.assign("1", () => Task.Result.make.ok(1)));

	const allowed = pipe(base, Task.Result.assign("visits", () => Task.Result.make.ok(1)));

	expectTypeOf(allowed).toEqualTypeOf<Task.Result<never, { name: string; } & { visits: number; }>>();
});

test("match: mixed sync and async handlers resolve to one value type", () => {
	const task: Task.Result<string, number> = constTruthyBool() ? Task.Result.make.ok(1) : Task.Result.make.err("e");
	const mixed = pipe(
		task,
		Task.Result.match({ ok: async (value: number) => await Promise.resolve(value * 2), err: () => 0 }),
	);

	expectTypeOf(mixed).toEqualTypeOf<Task<number>>();
});

test("match: a choice between an Ok-only and an Err-only task reaches both handlers", () => {
	const choice: Task.Result<never, number> | Task.Result<string, never> = constTruthyBool()
		? Task.Result.make.ok(1)
		: Task.Result.make.err("e");
	const matched = pipe(choice, Task.Result.match({ ok: (value) => value + 1, err: (error) => error.length }));

	expectTypeOf(matched).toEqualTypeOf<Task<number>>();
});

test("struct: dynamic dictionary keys stay optional", () => {
	const fields: Record<string, Task.Result<string, number>> = { x: Task.Result.make.ok(1) };
	const struct = Task.Result.struct(fields);

	pipe(
		struct,
		Task.Result.map((record) => {
			expectTypeOf(record.x).toEqualTypeOf<number | undefined>();

			// @ts-expect-error — an unproven dictionary key is not a number
			return record.missing.toFixed();
		}),
	);
});

test("mapError: accepts a union of differently-typed tasks and preserves both channels", () => {
	const okTask: Task.Result<"e1", number> = Task.Result.make.ok(1);
	const errTask: Task.Result<"e2", string> = Task.Result.make.err("e2");
	const union: Task.Result<"e1", number> | Task.Result<"e2", string> = constTruthyBool() ? okTask : errTask;

	const mapped = pipe(
		union,
		Task.Result.mapError((error) => {
			expectTypeOf(error).toEqualTypeOf<"e1" | "e2">();

			return error.length;
		}),
	);

	expectTypeOf(mapped).toEqualTypeOf<Task.Result<number, number | string>>();
});

test("getOrElse: accepts a union of differently-typed tasks", () => {
	const okTask: Task.Result<"e1", number> = Task.Result.make.ok(1);
	const errTask: Task.Result<"e2", string> = Task.Result.make.err("e2");
	const union: Task.Result<"e1", number> | Task.Result<"e2", string> = constTruthyBool() ? okTask : errTask;

	expectTypeOf(pipe(union, Task.Result.getOrElse(() => true))).toEqualTypeOf<Task<number | string | boolean>>();
});

test("recover and recoverUnless: accept a union of differently-typed tasks", () => {
	const okTask: Task.Result<"e1", number> = Task.Result.make.ok(1);
	const errTask: Task.Result<"e2", string> = Task.Result.make.err("e2");
	const union: Task.Result<"e1", number> | Task.Result<"e2", string> = constTruthyBool() ? okTask : errTask;

	const recovered = pipe(
		union,
		Task.Result.recover((error) => {
			expectTypeOf(error).toEqualTypeOf<"e1" | "e2">();

			return Task.Result.make.ok(false);
		}),
	);

	expectTypeOf(recovered).toEqualTypeOf<Task.Result<never, number | string | boolean>>();

	const recoveredUnless = pipe(
		union,
		Task.Result.recoverUnless((error) => error.length > 1, (error) => Task.Result.make.ok(error.length)),
	);

	expectTypeOf(recoveredUnless).toEqualTypeOf<Task.Result<"e1" | "e2", number | string>>();
});

test("tapError, mapBoth, ensure, and matchValue: accept a union of differently-typed tasks", () => {
	const okTask: Task.Result<"e1", number> = Task.Result.make.ok(1);
	const errTask: Task.Result<"e2", string> = Task.Result.make.err("e2");
	const union: Task.Result<"e1", number> | Task.Result<"e2", string> = constTruthyBool() ? okTask : errTask;

	const tapped = pipe(
		union,
		Task.Result.tapError((error) => {
			expectTypeOf(error).toEqualTypeOf<"e1" | "e2">();
		}),
	);

	expectTypeOf(tapped).toEqualTypeOf<Task.Result<"e1" | "e2", number | string>>();

	const mappedBoth = pipe(
		union,
		Task.Result.mapBoth((error) => {
			expectTypeOf(error).toEqualTypeOf<"e1" | "e2">();

			return error.length;
		}, (value) => {
			expectTypeOf(value).toEqualTypeOf<number | string>();

			return String(value);
		}),
	);

	expectTypeOf(mappedBoth).toEqualTypeOf<Task.Result<number, string>>();

	const ensured = pipe(union, Task.Result.ensure((value) => value !== "", () => "empty" as const));

	expectTypeOf(ensured).toEqualTypeOf<Task.Result<"e1" | "e2" | "empty", number | string>>();

	const matched = Task.Result.matchValue(union, {
		ok: (value) => {
			expectTypeOf(value).toEqualTypeOf<number | string>();

			return String(value);
		},
		err: (error) => {
			expectTypeOf(error).toEqualTypeOf<"e1" | "e2">();

			return error.length;
		},
	});

	expectTypeOf(matched).toEqualTypeOf<Task<string | number>>();
});

test("tapError and ensure: annotated wider callbacks preserve the task's channels", () => {
	const source: Task.Result<"e1", number> = Task.Result.make.ok(1);

	const tappedErr = pipe(source, Task.Result.tapError((_error: string) => {}));

	expectTypeOf(tappedErr).toEqualTypeOf<Task.Result<"e1", number>>();

	const ensured = pipe(source, Task.Result.ensure((value: number | string) => value !== "", () => "empty" as const));

	expectTypeOf(ensured).toEqualTypeOf<Task.Result<"e1" | "empty", number>>();

	const mappedErr = pipe(source, Task.Result.mapError((error: string) => error.length));

	expectTypeOf(mappedErr).toEqualTypeOf<Task.Result<number, number>>();

	const mappedBoth = pipe(
		source,
		Task.Result.mapBoth((error: string) => error.length, (value: number | string) => String(value)),
	);

	expectTypeOf(mappedBoth).toEqualTypeOf<Task.Result<number, string>>();
});

test("match: standalone annotated mapper widens unrelated handler returns to their union", () => {
	const mapper = Task.Result.match({ ok: (value: number) => `${value}`, err: (error: string) => error.length });

	expectTypeOf(mapper).toEqualTypeOf<(task: Task.Result<string, number>) => Task<string | number>>();

	// @ts-expect-error — the mapper accepts only Task.Result<string, number>
	mapper(Task.Result.make.ok("wrong"));
});

test("mapError, tapError, recover, ensure, and mapBoth: curried standalone form infers the task channels", () => {
	const source: Task.Result<"e1", number> = Task.Result.make.ok(1);

	expectTypeOf(Task.Result.mapError((error: string) => error.length)(source)).toEqualTypeOf<
		Task.Result<number, number>
	>();
	expectTypeOf(Task.Result.tapError((_error: string) => {})(source)).toEqualTypeOf<Task.Result<"e1", number>>();
	expectTypeOf(Task.Result.recover((_error: string) => Task.Result.make.ok(false))(source)).toEqualTypeOf<
		Task.Result<never, number | boolean>
	>();
	expectTypeOf(Task.Result.ensure((value: number) => value > 0, () => "neg" as const)(source)).toEqualTypeOf<
		Task.Result<"e1" | "neg", number>
	>();
	expectTypeOf(Task.Result.mapBoth((error: string) => error.length, (value: number) => String(value))(source))
		.toEqualTypeOf<Task.Result<number, string>>();
});

test("apply: accepts a union of differently-typed function tasks", () => {
	const functionTask: Task.Result<"e1", (n: number) => string> | Task.Result<"e2", (n: number) => number> =
		constTruthyBool() ? Task.Result.make.ok((n: number) => String(n)) : Task.Result.make.err("e2");

	const applied = pipe(functionTask, Task.Result.apply(Task.Result.make.ok(1)));

	expectTypeOf(applied).toEqualTypeOf<Task.Result<"e1" | "e2", string | number>>();
});

test("ensure and apply: explicit type arguments keep their leading public positions", () => {
	const source: Task.Result<"e1", number> = Task.Result.make.ok(1);

	const ensured = pipe(source, Task.Result.ensure<number, "nonpositive">((value) => value > 0, () => "nonpositive"));

	expectTypeOf(ensured).toEqualTypeOf<Task.Result<"e1" | "nonpositive", number>>();

	const refined = pipe(
		source,
		Task.Result.ensure<number, 1, "not-one">((value): value is 1 => value === 1, () => "not-one"),
	);

	expectTypeOf(refined).toEqualTypeOf<Task.Result<"e1" | "not-one", 1>>();

	const amount: Task.Result<"rate", number> = Task.Result.make.ok(1);
	const formatter: Task.Result<"no-rate", (value: number) => string> = Task.Result.make.ok(String);
	const applied = pipe(formatter, Task.Result.apply(amount)<string, "no-rate">);

	expectTypeOf(applied).toEqualTypeOf<Task.Result<"rate" | "no-rate", string>>();
});

test("tapError and recoverUnless: standalone calls accept exact single-type annotations", () => {
	const source: Task.Result<"e1", number> = Task.Result.make.ok(1);

	expectTypeOf(Task.Result.tapError((_error: "e1") => {})(source)).toEqualTypeOf<Task.Result<"e1", number>>();
	expectTypeOf(Task.Result.recoverUnless((error: "e1") => error === "e1", () => Task.Result.make.ok(0))(source))
		.toEqualTypeOf<Task.Result<"e1", number>>();

	function wrapTapError<E, A>(task: Task.Result<E, A>, sideEffect: (error: E) => void) {
		return pipe(task, Task.Result.tapError(sideEffect));
	}

	expectTypeOf(wrapTapError(source, () => {})).toEqualTypeOf<Task.Result<"e1", number>>();
});

test("match and matchValue: preserve handler object-literal discriminants and branch fields", () => {
	const source: Task.Result<string, number> = constTruthyBool() ? Task.Result.make.ok(1) : Task.Result.make.err("bad");

	const matched = pipe(
		source,
		Task.Result.match({ ok: (value) => ({ kind: "ready", v: value }), err: () => ({ kind: "failed" }) }),
	);

	expectTypeOf(matched).toEqualTypeOf<
		Task<{ readonly kind: "ready"; readonly v: number; } | { readonly kind: "failed"; }>
	>();

	const direct = Task.Result.matchValue(source, {
		ok: (value) => ({ kind: "ready", v: value }),
		err: () => ({ kind: "failed" }),
	});

	expectTypeOf(direct).toEqualTypeOf<
		Task<{ readonly kind: "ready"; readonly v: number; } | { readonly kind: "failed"; }>
	>();

	const narrowed = pipe(
		matched,
		Task.map((view) => {
			if (view.kind === "ready") {
				expectTypeOf(view.v).toEqualTypeOf<number>();

				return view.kind;
			}

			expectTypeOf(view.kind).toEqualTypeOf<"failed">();

			return view.kind;
		}),
	);

	expectTypeOf(narrowed).toEqualTypeOf<Task<"ready" | "failed">>();
});

test("match: top-level arrays returned from handlers stay mutable", () => {
	const source: Task.Result<string, number> = constTruthyBool() ? Task.Result.make.ok(1) : Task.Result.make.err("bad");

	const tags = pipe(source, Task.Result.match({ ok: (value) => [String(value)], err: () => [] }));

	expectTypeOf(tags).toEqualTypeOf<Task<string[]>>();
});

test("match: shared-return overload normalises the handler return", () => {
	const literal = Task.Result.match<string, number, "ok" | "err">({ ok: () => "ok", err: () => "err" });

	expectTypeOf(literal).toEqualTypeOf<(task: Task.Result<string, number>) => Task<string>>();

	const tagged = Task.Result.match<string, number, { kind: "ok"; value: number; } | { kind: "err"; error: string; }>({
		ok: (value) => ({ kind: "ok", value }),
		err: (error) => ({ kind: "err", error }),
	});

	expectTypeOf(tagged).toEqualTypeOf<
		(task: Task.Result<string, number>) => Task<{ kind: "ok"; value: number; } | { kind: "err"; error: string; }>
	>();

	const explicit = Task.Result.match<string, number, string>({ ok: (value) => `id: ${value}`, err: (error) => error });

	expectTypeOf(explicit).toEqualTypeOf<(task: Task.Result<string, number>) => Task<string>>();
});

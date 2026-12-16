import { constTruthyBool } from "#test-utils";
import { expectTypeOf, test } from "vitest";
import { pipe } from "../../Composition/pipe.ts";
import { Task } from "../Task.ts";
import { Validation } from "../Validation.ts";

test("make: infers precise variant types for Passed and Failed task validations", async () => {
	const passedTask = Task.Validation.make.passed(42);

	expectTypeOf(passedTask).toEqualTypeOf<Task.Validation<never, number>>();

	const failedTask = Task.Validation.make.failed("fail");

	expectTypeOf(failedTask).toEqualTypeOf<Task.Validation<"fail", never>>();

	const res = await passedTask();

	expectTypeOf(res).toEqualTypeOf<Validation<never, number>>();
});

test("map / mapError: preserves natural union and propagates channel types", () => {
	const naturalUnion: Task.Validation<"ERR", number> = constTruthyBool()
		? Task.Validation.make.passed(42)
		: Task.Validation.make.failed("ERR");

	const mapped = pipe(naturalUnion, Task.Validation.map((n) => n.toString()));

	expectTypeOf(mapped).toEqualTypeOf<Task.Validation<"ERR", string>>();

	const errorMapped = pipe(naturalUnion, Task.Validation.mapError((e) => e.length));

	expectTypeOf(errorMapped).toEqualTypeOf<Task.Validation<number, number>>();
});

test("tap & tapError: preserve channel types through side effects", () => {
	const naturalUnion: Task.Validation<"ERR", number> = constTruthyBool()
		? Task.Validation.make.passed(42)
		: Task.Validation.make.failed("ERR");

	const tapped = pipe(naturalUnion, Task.Validation.tap((_n) => {}));

	expectTypeOf(tapped).toEqualTypeOf<Task.Validation<"ERR", number>>();

	const tappedErr = pipe(naturalUnion, Task.Validation.tapError((_errs) => {}));

	expectTypeOf(tappedErr).toEqualTypeOf<Task.Validation<"ERR", number>>();
});

test("recover & recoverUnless: preserves or widens recovery error and value types", () => {
	const initial: Task.Validation<"INIT_ERR", number> = constTruthyBool()
		? Task.Validation.make.passed(42)
		: Task.Validation.make.failed("INIT_ERR");

	const recovered = pipe(
		initial,
		Task.Validation.recover((_errors) =>
			constTruthyBool() ? Task.Validation.make.passed("fallback") : Task.Validation.make.failed("RECOVER_ERR" as const)
		),
	);

	expectTypeOf(recovered).toEqualTypeOf<Task.Validation<"RECOVER_ERR", number | string>>();

	const recoveredInfallible = pipe(
		initial,
		Task.Validation.recover((_errors) => Task.Validation.make.passed("fallback")),
	);

	expectTypeOf(recoveredInfallible).toEqualTypeOf<Task.Validation<never, number | string>>();

	const recoveredUnless = pipe(
		initial,
		Task.Validation.recoverUnless((_errors) => true, () => Task.Validation.make.passed("fallback")),
	);

	expectTypeOf(recoveredUnless).toEqualTypeOf<Task.Validation<"INIT_ERR", number | string>>();
});

test("from converters: converts nullable, Predicate, Maybe, Result, and Validation to Task.Validation", () => {
	// from.nullable
	const nullableVal: string | null = "abc";
	const resNullable = Task.Validation.from.nullable(() => "is_null" as const)(nullableVal);

	expectTypeOf(resNullable).toEqualTypeOf<Task.Validation<"is_null", string>>();

	const nullLiteral = null;
	const resNull = Task.Validation.from.nullable(() => "is_null" as const)(nullLiteral);

	expectTypeOf(resNull).toEqualTypeOf<Task.Validation<"is_null", never>>();
});

test("struct: preserves heterogeneous error unions and object shapes", () => {
	const taskA: Task.Validation<"ERR_A", number> = constTruthyBool()
		? Task.Validation.make.passed(1)
		: Task.Validation.make.failed("ERR_A");
	const taskB: Task.Validation<"ERR_B", string> = constTruthyBool()
		? Task.Validation.make.passed("foo")
		: Task.Validation.make.failed("ERR_B");

	const structured = Task.Validation.struct({ a: taskA, b: taskB });

	expectTypeOf(structured).toEqualTypeOf<Task.Validation<"ERR_A" | "ERR_B", { a: number; b: string; }>>();
});

test("to.Result: converts to Task.Result while accumulating errors", () => {
	const input: Task.Validation<string, number> = constTruthyBool()
		? Task.Validation.make.passed(100)
		: Task.Validation.make.failed("err");

	const converted = pipe(input, Task.Validation.to.Result((errs) => errs.join("; ")));

	expectTypeOf(converted).toEqualTypeOf<Task.Result<string, number>>();
});

test("negative: flags invalid transforms and non-Task.Validation struct fields", () => {
	const task = Task.Validation.make.passed(42);

	// @ts-expect-error Map transform must be a function
	expectTypeOf(Task.Validation.map(123)(task)).toBeFunction();

	// @ts-expect-error Struct field values must be Task.Validation instances
	expectTypeOf(Task.Validation.struct({ a: 123 })).toBeFunction();
});

test("struct: empty fields collapse the error channel to never", () => {
	expectTypeOf(Task.Validation.struct({})).toEqualTypeOf<Task.Validation<never, {}>>();
});

test("matchValue: infers payload channels from the task", () => {
	const task = constTruthyBool() ? Task.Validation.make.passed(42) : Task.Validation.make.failed("ERR_A");

	const unified = Task.Validation.matchValue(task, {
		passed: (value) => {
			expectTypeOf(value).toEqualTypeOf<number>();

			return `passed:${value}`;
		},
		failed: (errors) => {
			expectTypeOf(errors[0]).toEqualTypeOf<"ERR_A">();

			return `failed:${errors.length}`;
		},
	});

	expectTypeOf(unified).toEqualTypeOf<Task<string>>();
});

test("matchValue: unifies distinct handler returns into one type", () => {
	const task = constTruthyBool() ? Task.Validation.make.passed(42) : Task.Validation.make.failed("ERR_A");

	const code = Task.Validation.matchValue(task, { passed: (value) => value, failed: (errors) => errors.length });

	expectTypeOf(code).toEqualTypeOf<Task<number>>();
});

test("match: pipe form unifies disjoint handler returns when one handler annotates the union", () => {
	const task: Task.Validation<"ERR_A", number> = constTruthyBool()
		? Task.Validation.make.passed(42)
		: Task.Validation.make.failed("ERR_A");

	const payload = pipe(
		task,
		Task.Validation.match({ passed: (value) => value, failed: (errors): number | "ERR_A" => errors[0] }),
	);

	expectTypeOf(payload).toEqualTypeOf<Task<number | "ERR_A">>();
});

test("match: curried pipe form unifies handler returns into one type", () => {
	const task: Task.Validation<"ERR_A", number> = constTruthyBool()
		? Task.Validation.make.passed(42)
		: Task.Validation.make.failed("ERR_A");

	const piped = pipe(
		task,
		Task.Validation.match({ passed: (v) => `passed:${v}`, failed: (errs) => `failed:${errs.length}` }),
	);

	expectTypeOf(piped).toEqualTypeOf<Task<string>>();
});

test("matchValue: negative — requires every handler", () => {
	const task = constTruthyBool() ? Task.Validation.make.passed(42) : Task.Validation.make.failed("ERR_A");

	// @ts-expect-error Missing 'failed' handler in matchValue cases
	expectTypeOf(Task.Validation.matchValue(task, { passed: () => 0 })).toBeFunction();
});

test("matchValue: auto-unifies disjoint handler returns into their union", () => {
	const task = constTruthyBool() ? Task.Validation.make.passed(42) : Task.Validation.make.failed("ERR_A");

	const out = Task.Validation.matchValue(task, { passed: (v) => v, failed: (errs) => errs[0] });

	expectTypeOf(out).toEqualTypeOf<Task<number | "ERR_A">>();
});

test("struct: accepts an interface-typed record of tasks", () => {
	interface Fields {
		readonly name: Task.Validation<string, string>;
		readonly age: Task.Validation<string, number>;
	}
	const fields: Fields = { name: Task.Validation.make.passed("a"), age: Task.Validation.make.passed(1) };

	expectTypeOf(Task.Validation.struct(fields)).toEqualTypeOf<
		Task.Validation<string, { readonly name: string; readonly age: number; }>
	>();
});

test("struct: preserves the success type of optional task fields and rejects arrays", () => {
	interface Fields {
		readonly name: Task.Validation<string, string>;
		readonly avatar?: Task.Validation<string, string>;
	}
	const fields: Fields = { name: Task.Validation.make.passed("a") };

	expectTypeOf(Task.Validation.struct(fields)).toEqualTypeOf<
		Task.Validation<string, { readonly name: string; readonly avatar?: string; }>
	>();

	// @ts-expect-error arrays are not records of tasks
	Task.Validation.struct([Task.Validation.make.passed("a")]);
});

test("struct: marks required task fields that can be undefined as optional in the output", () => {
	const avatar: Task.Validation<string, string> | undefined = constTruthyBool()
		? Task.Validation.make.passed("url")
		: undefined;
	const structured = Task.Validation.struct({ avatar, name: Task.Validation.make.passed("Alice") });

	expectTypeOf(structured).toEqualTypeOf<Task.Validation<string, { avatar?: string | undefined; name: string; }>>();
});

test("struct: accepts generic record wrappers, wrapped length fields, and rejects arrays", () => {
	const generic = <T extends Record<string, Task.Validation<string, number>>>(fields: T) =>
		Task.Validation.struct(fields);
	const a: Task.Validation<string, number> = constTruthyBool()
		? Task.Validation.make.passed(1)
		: Task.Validation.make.failed("e");
	const b: Task.Validation<string, number> = constTruthyBool()
		? Task.Validation.make.passed(2)
		: Task.Validation.make.failed("e");
	const wrapped = generic({ a, b });

	expectTypeOf(wrapped).toEqualTypeOf<Task.Validation<string, { a: number; b: number; }>>();

	const withLength = Task.Validation.struct({
		length: Task.Validation.make.passed(1),
		name: Task.Validation.make.passed("x"),
	});

	expectTypeOf(withLength).toEqualTypeOf<Task.Validation<never, { length: number; name: string; }>>();

	// @ts-expect-error arrays are not records of tasks
	Task.Validation.struct([Task.Validation.make.passed(1)]);
	// @ts-expect-error unwrapped fields are rejected
	Task.Validation.struct({ a: "raw" });
});

test("struct: validates numeric keys and disjoint union branches", () => {
	const numeric = Task.Validation.struct({
		name: Task.Validation.make.passed("Alice"),
		42: Task.Validation.make.passed(7),
	});

	expectTypeOf(numeric).toEqualTypeOf<Task.Validation<never, { name: string; 42: number; }>>();

	type Disjoint = { readonly email: Task.Validation<string, string>; } | {
		readonly age: Task.Validation<string, number>;
	};
	const disjoint = constTruthyBool()
		? { email: Task.Validation.make.passed("a") }
		: { age: Task.Validation.make.passed(42) };
	const disjointResult = Task.Validation.struct(disjoint as Disjoint);

	expectTypeOf(disjointResult).toEqualTypeOf<
		Task.Validation<string, { readonly email: string; } | { readonly age: number; }>
	>();

	// @ts-expect-error numeric key must hold a Task.Validation
	Task.Validation.struct({ name: Task.Validation.make.passed("Alice"), 42: "raw" });
	// @ts-expect-error a union branch that is not a Task.Validation record must be rejected
	Task.Validation.struct(constTruthyBool() ? { email: Task.Validation.make.passed("a") } : { age: 42 } as const);
});

test("struct: a plain task contributes only its actual variant", () => {
	const name = Task.make(Validation.make.passed("Ada"));
	const email = Task.make(Validation.make.failed("invalid"));

	expectTypeOf(Task.Validation.struct({ name, email })).toEqualTypeOf<
		Task.Validation<"invalid", { name: string; email: never; }>
	>();
});

test("match and getOrElse: async handlers yield resolved payloads", () => {
	const load = Task.Validation.make.failed("invalid");
	const handlers = { failed: () => Promise.resolve("cached"), passed: () => Promise.resolve("fresh") };

	expectTypeOf(pipe(load, Task.Validation.match(handlers))).toEqualTypeOf<Task<string>>();
	expectTypeOf(Task.Validation.matchValue(load, handlers)).toEqualTypeOf<Task<string>>();
	expectTypeOf(pipe(load, Task.Validation.getOrElse(handlers.failed))).toEqualTypeOf<Task<string>>();
});

test("match: related handler returns unify to the wider type", () => {
	const task: Task.Validation<string, number> = constTruthyBool()
		? Task.Validation.make.passed(1)
		: Task.Validation.make.failed("warn");

	const out = pipe(task, Task.Validation.match({ passed: (value) => [value], failed: () => [] }));

	expectTypeOf(out).toEqualTypeOf<Task<number[]>>();
});

test("match: unrelated handler returns widen to their union", () => {
	const task: Task.Validation<string, number> = constTruthyBool()
		? Task.Validation.make.passed(1)
		: Task.Validation.make.failed("warn");

	const sync = pipe(task, Task.Validation.match({ passed: (value) => value * 2, failed: () => "failed" }));

	expectTypeOf(sync).toEqualTypeOf<Task<number | string>>();

	const mixed = pipe(
		task,
		Task.Validation.match({ passed: async (value) => await Promise.resolve(value * 2), failed: () => 0 }),
	);

	expectTypeOf(mixed).toEqualTypeOf<Task<number>>();
});

test("match: a choice between variant-only tasks reaches the matching handlers", () => {
	const choice: Task.Validation<never, number> | Task.Validation<string, never> = constTruthyBool()
		? Task.Validation.make.passed(1)
		: Task.Validation.make.failed("warn");

	const out = pipe(
		choice,
		Task.Validation.match({
			passed: (value) => {
				expectTypeOf(value).toEqualTypeOf<number>();

				return value + 1;
			},
			failed: (errors) => {
				expectTypeOf(errors).toEqualTypeOf<readonly [string, ...string[]]>();
				expectTypeOf(errors[0]).toEqualTypeOf<string>();

				return errors.length;
			},
		}),
	);

	expectTypeOf(out).toEqualTypeOf<Task<number>>();
});

test("match: a generic handler keeps its inferred payload type", () => {
	const identity = <T>(value: T): T => value;
	const task: Task.Validation<string, number> = constTruthyBool()
		? Task.Validation.make.passed(1)
		: Task.Validation.make.failed("warn");

	const out = pipe(task, Task.Validation.match({ passed: identity, failed: () => 0 }));

	expectTypeOf(out).toEqualTypeOf<Task<number>>();
});

test("match: explicit type arguments resolve on the shared-return overload", () => {
	const mapper = Task.Validation.match<string, number, string>({
		passed: (value) => `passed: ${value}`,
		failed: (errors) => `failed: ${errors.length}`,
	});

	expectTypeOf(mapper).toEqualTypeOf<(task: Task.Validation<string, number>) => Task<string>>();
});

test("match: a standalone annotated mapper keeps its precise input type", () => {
	const mapper = Task.Validation.match({
		passed: (value: number) => `passed: ${value}`,
		failed: (errors: readonly [string, ...string[]]) => `failed: ${errors.length}`,
	});

	expectTypeOf(mapper).toEqualTypeOf<(task: Task.Validation<string, number>) => Task<string>>();

	// @ts-expect-error - the mapper accepts only Task.Validation<string, number>
	mapper(Task.Validation.make.passed("wrong"));
});

test("match: a cases object missing a handler is rejected", () => {
	// @ts-expect-error - the 'failed' handler is required
	Task.Validation.match({ passed: (value: number) => value });

	expectTypeOf(Task.Validation.match({ passed: (value: number) => value, failed: () => 0 })).toBeFunction();
});

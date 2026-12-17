import { expectTypeOf, test } from "vitest";
import type { Duration } from "../../Types/Duration.ts";
import { pipe } from "../pipe.ts";
import { tapAsync, tapInspect, tapLog, tapTime } from "../tap.ts";

test("tap helpers: infer the piped value type when pre-bound", () => {
	const log = tapLog({ label: "user" });
	const inspect = tapInspect({ depth: 2 });
	const effect = tapAsync(async (_value: { id: number; }) => {});
	const bare = tapLog();

	const logged = pipe({ id: 1, name: "a" }, log, (u) => u.name);

	expectTypeOf(logged).toEqualTypeOf<string>();

	const inspected = pipe({ id: 1 }, inspect, (u) => u.id);

	expectTypeOf(inspected).toEqualTypeOf<number>();

	const tapped = pipe({ id: 1 }, effect, (u) => u.id);

	expectTypeOf(tapped).toEqualTypeOf<number>();

	expectTypeOf(bare(42)).toEqualTypeOf<number>();
	expectTypeOf(pipe({ name: "a" }, bare)).toEqualTypeOf<{ name: string; }>();
});

test("tapTime: passes a branded Duration to onFinish", () => {
	const state: { duration: Duration | null; } = { duration: null };

	pipe(
		10,
		tapTime((_n: number) => {}, {
			onFinish: (duration) => {
				expectTypeOf(duration).toEqualTypeOf<Duration>();

				state.duration = duration;
			},
		}),
	);

	expectTypeOf(state.duration).toEqualTypeOf<Duration | null>();
});

test("tapLog: a formatter keeps the piped value type through the step", () => {
	const log = tapLog({ logger: (_message) => {}, formatter: (value: { value: number; }) => `value is ${value.value}` });

	const result = pipe({ value: 10 }, log);

	expectTypeOf(result).toEqualTypeOf<{ value: number; }>();
});

test("tapLog: an inline formatter is contextually typed from the piped value", () => {
	const result = pipe({ value: 10 }, tapLog({ formatter: (value) => `value is ${value.value}` }));

	expectTypeOf(result).toEqualTypeOf<{ value: number; }>();
});

test("tapLog: a broader formatter preserves the piped value's own type", () => {
	type Base = { id: number; };
	type Full = Base & { name: string; };
	const full: Full = { id: 1, name: "Alice" };
	const logBase = tapLog({ formatter: (value: Base) => String(value.id) });

	const logged = pipe(full, logBase);

	expectTypeOf(logged).toEqualTypeOf<Full>();
	expectTypeOf(logBase(full)).toEqualTypeOf<Full>();

	const name = pipe(full, logBase, (user) => user.name);

	expectTypeOf(name).toEqualTypeOf<string>();
});

test("tapLog: an unknown-typed formatter keeps the pipeline type", () => {
	type User = { id: number; name: string; };
	const user: User = { id: 1, name: "Alice" };
	const log = tapLog({ formatter: (value: unknown) => String(value) });

	expectTypeOf(pipe(user, log)).toEqualTypeOf<User>();
	expectTypeOf(pipe(user, log, (u) => u.name)).toEqualTypeOf<string>();
});

test("tapLog: a pre-bound number formatter rejects a mismatched value", () => {
	const logNumber = tapLog({ formatter: (value: number) => String(value) });

	expectTypeOf(pipe(42, logNumber)).toEqualTypeOf<number>();

	// @ts-expect-error — the formatter requires a number, so a string cannot be piped
	expectTypeOf(pipe("text", logNumber)).toBeString();
});

test("tapLog: an options variable with an optional formatter still constrains the piped value", () => {
	const structural: { label: string; formatter?: (value: number) => string; } = { label: "count" };
	const logStructural = tapLog(structural);

	expectTypeOf(pipe(42, logStructural)).toEqualTypeOf<number>();
	// @ts-expect-error — the optional formatter still requires a number value
	expectTypeOf(pipe("text", logStructural)).toBeString();

	const options: tapLog.Options<number> = { label: "count" };
	const logOptions = tapLog(options);

	expectTypeOf(pipe(42, logOptions)).toEqualTypeOf<number>();
	// @ts-expect-error — the typed options still require a number value
	expectTypeOf(pipe("text", logOptions)).toBeString();
});

test("tapLog: an undefined formatter leaves the helper generic", () => {
	const log = tapLog({ formatter: undefined });

	expectTypeOf(pipe("text", log)).toEqualTypeOf<string>();
	expectTypeOf(pipe(42, log)).toEqualTypeOf<number>();
});

test("tapLog: an explicit type argument constrains the accepted value", () => {
	type User = { id: number; name: string; };
	const user: User = { id: 1, name: "Alice" };
	const logUser = tapLog<User>({ label: "User" });

	expectTypeOf(pipe(user, logUser)).toEqualTypeOf<User>();
	expectTypeOf(pipe(user, logUser, (u) => u.name)).toEqualTypeOf<string>();

	// @ts-expect-error — the explicit type argument rejects unrelated values
	expectTypeOf(pipe({ id: "other" }, logUser)).toEqualTypeOf<User>();
});

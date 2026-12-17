import { describe, expectTypeOf, it } from "vitest";
import type { Duration } from "../../Types/Duration.ts";
import { pipe } from "../pipe.ts";
import { tap, tapAsync, tapInspect, tapLog, tapTime } from "../tap.ts";

describe("tap combinators type-level tests", () => {
	it("infers the piped value type when helpers are pre-bound", () => {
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

	it("preserves the value type for inline tap steps", () => {
		expectTypeOf(pipe(42, tap((_n) => {}))).toEqualTypeOf<number>();
		expectTypeOf(pipe(42, tapLog())).toEqualTypeOf<number>();
		expectTypeOf(pipe(42, tapLog({ label: "Count" }))).toEqualTypeOf<number>();
		expectTypeOf(pipe({ id: 1 }, tapInspect({ depth: 2 }))).toEqualTypeOf<{ id: number; }>();
		expectTypeOf(pipe(42, tapAsync(async (_n: number) => {}))).toEqualTypeOf<number>();
		expectTypeOf(pipe(42, tapTime((_n: number) => {}, { label: "timer" }))).toEqualTypeOf<number>();
	});

	it("passes a branded Duration to tapTime onFinish", () => {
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

	it("binds tapLog formatter parameter to the piped value type", () => {
		const log = tapLog({ logger: (_message) => {}, formatter: (value: { value: number; }) => `value is ${value.value}` });

		const result = pipe({ value: 10 }, log);

		expectTypeOf(result).toEqualTypeOf<{ value: number; }>();
	});

	it("rejects mismatched pre-bound values", () => {
		const log = tapLog({ label: "count" });

		// @ts-expect-error a formatter-bound helper rejects a piped value of another type
		expectTypeOf(pipe("text", tapLog({ formatter: (value: number) => String(value) }))).toBeString();
		expectTypeOf(pipe("text", log)).toEqualTypeOf<string>();
	});
});

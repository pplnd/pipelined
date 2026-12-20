import { describe, expectTypeOf, it } from "vitest";
import { Duration } from "../Duration.ts";
import { TimeoutPolicy } from "../TimeoutPolicy.ts";

describe("TimeoutPolicy type-level tests", () => {
	it("infers the literal error type from `onTimeout`", () => {
		const policy = TimeoutPolicy.after({ duration: Duration.seconds(5), onTimeout: () => "timed out" });

		expectTypeOf(policy).toEqualTypeOf<TimeoutPolicy<"timed out">>();
	});

	it("accepts an explicit error type argument", () => {
		const policy = TimeoutPolicy.after<"x">({ duration: Duration.seconds(5), onTimeout: () => "x" });

		expectTypeOf(policy).toEqualTypeOf<TimeoutPolicy<"x">>();
	});
});

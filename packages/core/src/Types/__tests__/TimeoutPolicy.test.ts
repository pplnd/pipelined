import { expect, test } from "vitest";
import { Duration } from "../Duration.ts";
import { TimeoutPolicy } from "../TimeoutPolicy.ts";

test("after: returns a policy with exactly the passed duration and onTimeout references", () => {
	const duration = Duration.seconds(5);
	const onTimeout = (): string => "timed out";

	const policy = TimeoutPolicy.after({ duration, onTimeout });

	expect(Object.keys(policy)).toStrictEqual(["duration", "onTimeout"]);
	expect(policy.duration).toBe(duration);
	expect(policy.onTimeout).toBe(onTimeout);
});

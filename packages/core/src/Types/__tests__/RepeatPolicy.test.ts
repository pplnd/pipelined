import { expect, test } from "vitest";
import { Duration } from "../Duration.ts";
import { RepeatPolicy } from "../RepeatPolicy.ts";

const delayMs = (delay: Duration | null): number => (delay === null ? -1 : Duration.to.milliseconds(delay));

test("spacing: repeats exactly `every` after each settled attempt", () => {
	const policy = RepeatPolicy.spacing({ every: Duration.milliseconds(100) });

	expect(delayMs(policy.getDelay({ tick: 1, elapsed: Duration.milliseconds(3) }))).toBe(100);
	expect(delayMs(policy.getDelay({ tick: 2, elapsed: Duration.milliseconds(7) }))).toBe(100);
});

test("spacing: jitter spreads delays across the upper half of `every`", () => {
	const policy = RepeatPolicy.spacing({ every: Duration.milliseconds(100), jitter: true });
	for (let i = 0; i < 20; i++) {
		const ms = delayMs(policy.getDelay({ tick: 1, elapsed: Duration.milliseconds(0) }));

		expect(ms).toBeGreaterThanOrEqual(50);
		expect(ms).toBeLessThan(100);
	}
});

test("cadence: aligns the next attempt to the next grid multiple", () => {
	const policy = RepeatPolicy.cadence({ every: Duration.milliseconds(10) });

	expect(delayMs(policy.getDelay({ tick: 1, elapsed: Duration.milliseconds(3) }))).toBe(7);
	expect(delayMs(policy.getDelay({ tick: 2, elapsed: Duration.milliseconds(12) }))).toBe(8);
	expect(delayMs(policy.getDelay({ tick: 3, elapsed: Duration.milliseconds(25) }))).toBe(5);
});

test("cadence: a settle landing on the grid fires once immediately", () => {
	const policy = RepeatPolicy.cadence({ every: Duration.milliseconds(10) });

	expect(delayMs(policy.getDelay({ tick: 2, elapsed: Duration.milliseconds(20) }))).toBe(0);
});

test("cadence: jitter offsets the grid within one period", () => {
	const policy = RepeatPolicy.cadence({ every: Duration.milliseconds(100), jitter: true });
	for (let i = 0; i < 20; i++) {
		const ms = delayMs(policy.getDelay({ tick: 1, elapsed: Duration.milliseconds(40) }));

		expect(ms).toBeGreaterThanOrEqual(0);
		expect(ms).toBeLessThan(100);
	}
});

test("spacing: a non-positive every returns null, scheduling no repeat", () => {
	const zero = RepeatPolicy.spacing({ every: Duration.milliseconds(0) });

	expect(zero.getDelay({ tick: 1, elapsed: Duration.milliseconds(0) })).toBeNull();

	const negative = RepeatPolicy.spacing({ every: Duration.milliseconds(-50) });

	expect(negative.getDelay({ tick: 1, elapsed: Duration.milliseconds(0) })).toBeNull();
});

test("cadence: a non-positive every returns null, scheduling no repeat", () => {
	const zero = RepeatPolicy.cadence({ every: Duration.milliseconds(0) });

	expect(zero.getDelay({ tick: 1, elapsed: Duration.milliseconds(25) })).toBeNull();

	const negative = RepeatPolicy.cadence({ every: Duration.milliseconds(-10) });

	expect(negative.getDelay({ tick: 1, elapsed: Duration.milliseconds(25) })).toBeNull();
});

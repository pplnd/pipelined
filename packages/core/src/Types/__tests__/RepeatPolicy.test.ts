import { expect, test, vi } from "vitest";
import { Maybe } from "../../Core/Maybe.ts";
import { Duration } from "../Duration.ts";
import { RepeatPolicy } from "../RepeatPolicy.ts";

const delayMs = (
	delay: Maybe<Duration>,
): number => (delay.kind === "None" ? -1 : Duration.to.milliseconds(delay.value));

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

test("cadence: a settle landing on the grid waits for the next unconsumed boundary", () => {
	const policy = RepeatPolicy.cadence({ every: Duration.milliseconds(10) });

	expect(delayMs(policy.getDelay({ tick: 2, elapsed: Duration.milliseconds(20) }))).toBe(10);
	expect(delayMs(policy.getDelay({ tick: 1, elapsed: Duration.milliseconds(0) }))).toBe(10);
});

test("cadence: an overrun skips the missed tick and aligns to the next boundary", () => {
	const policy = RepeatPolicy.cadence({ every: Duration.milliseconds(50) });

	expect(delayMs(policy.getDelay({ tick: 1, elapsed: Duration.milliseconds(75) }))).toBe(25);
	expect(delayMs(policy.getDelay({ tick: 1, elapsed: Duration.milliseconds(175) }))).toBe(25);
});

test("cadence: jitter offsets the grid within one period", () => {
	const policy = RepeatPolicy.cadence({ every: Duration.milliseconds(100), jitter: true });
	for (let i = 0; i < 20; i++) {
		const ms = delayMs(policy.getDelay({ tick: 1, elapsed: Duration.milliseconds(40) }));

		expect(ms).toBeGreaterThanOrEqual(0);
		expect(ms).toBeLessThan(100);
	}
});

test("cadence: jitter phase ahead of elapsed waits for the first offset boundary", () => {
	const random = vi.spyOn(Math, "random").mockReturnValue(0.75);
	try {
		const policy = RepeatPolicy.cadence({ every: Duration.milliseconds(100), jitter: true });

		expect(delayMs(policy.getDelay({ tick: 1, elapsed: Duration.milliseconds(40) }))).toBe(35);
	} finally {
		random.mockRestore();
	}
});

test("spacing: a non-positive every returns None, scheduling no repeat", () => {
	const zero = RepeatPolicy.spacing({ every: Duration.milliseconds(0) });

	expect(zero.getDelay({ tick: 1, elapsed: Duration.milliseconds(0) })).toStrictEqual(Maybe.make.none());

	const negative = RepeatPolicy.spacing({ every: Duration.milliseconds(-50) });

	expect(negative.getDelay({ tick: 1, elapsed: Duration.milliseconds(0) })).toStrictEqual(Maybe.make.none());
});

test("cadence: a non-positive every returns None, scheduling no repeat", () => {
	const zero = RepeatPolicy.cadence({ every: Duration.milliseconds(0) });

	expect(zero.getDelay({ tick: 1, elapsed: Duration.milliseconds(25) })).toStrictEqual(Maybe.make.none());

	const negative = RepeatPolicy.cadence({ every: Duration.milliseconds(-10) });

	expect(negative.getDelay({ tick: 1, elapsed: Duration.milliseconds(25) })).toStrictEqual(Maybe.make.none());
});

test("spacing: NaN and infinite periods return None instead of looping", () => {
	for (const every of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
		expect(
			RepeatPolicy.spacing({ every: Duration.milliseconds(every) }).getDelay({
				tick: 1,
				elapsed: Duration.milliseconds(0),
			}),
		).toStrictEqual(Maybe.make.none());
	}
});

test("cadence: NaN and infinite periods return None instead of looping", () => {
	for (const every of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
		expect(
			RepeatPolicy.cadence({ every: Duration.milliseconds(every) }).getDelay({
				tick: 1,
				elapsed: Duration.milliseconds(0),
			}),
		).toStrictEqual(Maybe.make.none());
	}
});

test("cadence: rounds fractional jitter delays up to the next millisecond", () => {
	const random = vi.spyOn(Math, "random").mockReturnValue(0.217);
	try {
		const policy = RepeatPolicy.cadence({ every: Duration.milliseconds(100), jitter: true });

		expect(delayMs(policy.getDelay({ tick: 1, elapsed: Duration.milliseconds(0) }))).toBe(22);
		expect(delayMs(policy.getDelay({ tick: 2, elapsed: Duration.milliseconds(22) }))).toBe(100);
		expect(delayMs(policy.getDelay({ tick: 3, elapsed: Duration.milliseconds(122) }))).toBe(100);
	} finally {
		random.mockRestore();
	}
});

test("spacing: preserves intervals above the native timer maximum", () => {
	const thirtyDays = 2_592_000_000;
	const policy = RepeatPolicy.spacing({ every: Duration.milliseconds(thirtyDays) });

	expect(delayMs(policy.getDelay({ tick: 1, elapsed: Duration.milliseconds(0) }))).toBe(thirtyDays);
});

test("cadence: preserves intervals above the native timer maximum", () => {
	const thirtyDays = 2_592_000_000;
	const policy = RepeatPolicy.cadence({ every: Duration.milliseconds(thirtyDays) });

	expect(delayMs(policy.getDelay({ tick: 1, elapsed: Duration.milliseconds(0) }))).toBe(thirtyDays);
	expect(delayMs(policy.getDelay({ tick: 1, elapsed: Duration.milliseconds(1) }))).toBe(thirtyDays - 1);
});

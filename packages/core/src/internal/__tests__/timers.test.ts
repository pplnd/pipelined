import { expect, test, vi } from "vitest";
import { MAX_TIMER_MS, scheduleTimer } from "../timers.ts";

test("scheduleTimer: fires once after the delay and can be cancelled before it fires", () => {
	vi.useFakeTimers();
	try {
		let fires = 0;
		scheduleTimer(25, () => fires++);
		vi.advanceTimersByTime(24);

		expect(fires).toBe(0);

		vi.advanceTimersByTime(1);

		expect(fires).toBe(1);

		vi.advanceTimersByTime(100);

		expect(fires).toBe(1);

		const cancel = scheduleTimer(25, () => fires++);
		vi.advanceTimersByTime(10);
		cancel();
		vi.advanceTimersByTime(100);

		expect(fires).toBe(1);
	} finally {
		vi.useRealTimers();
	}
});

test("scheduleTimer: chains timers past the native maximum and fires only at the full delay", () => {
	vi.useFakeTimers();
	try {
		let fires = 0;
		const every = 2_592_000_000; // 30 days, above the native timer maximum
		const cancel = scheduleTimer(every, () => fires++, 1_000_000_000);
		vi.advanceTimersByTime(every - 1);

		expect(fires).toBe(0);

		vi.advanceTimersByTime(1);

		expect(fires).toBe(1);
		expect(vi.getTimerCount()).toBe(0);

		cancel();
	} finally {
		vi.useRealTimers();
	}
});

test("scheduleTimer: cancelling between chained chunks prevents the callback", () => {
	vi.useFakeTimers();
	try {
		let fires = 0;
		const cancel = scheduleTimer(2_000, () => fires++, 500);
		vi.advanceTimersByTime(700);
		cancel();
		vi.advanceTimersByTime(5_000);

		expect(fires).toBe(0);
		expect(vi.getTimerCount()).toBe(0);
	} finally {
		vi.useRealTimers();
	}
});

test("scheduleTimer: invalid and non-positive delays fire on the next tick; infinity uses one maximum timer", () => {
	vi.useFakeTimers();
	try {
		let fires = 0;
		const bump = (): void => {
			fires++;
		};
		for (const delay of [Number.NaN, -5, 0]) {
			scheduleTimer(delay, bump);
		}
		vi.advanceTimersByTime(0);

		expect(fires).toBe(3);

		let infinityFires = 0;
		scheduleTimer(Number.POSITIVE_INFINITY, () => infinityFires++);
		vi.advanceTimersByTime(MAX_TIMER_MS - 1);

		expect(infinityFires).toBe(0);

		vi.advanceTimersByTime(1);

		expect(infinityFires).toBe(1);
	} finally {
		vi.useRealTimers();
	}
});

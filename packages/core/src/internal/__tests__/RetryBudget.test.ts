import { expect, test } from "vitest";
import { Duration } from "../../Types/Duration.ts";
import { normalizeBudgetMs, shouldStopRetrying } from "../RetryBudget.ts";

test("normalizeBudgetMs: leaves an absent budget undefined", () => {
	expect(normalizeBudgetMs({})).toBeUndefined();
});

test("normalizeBudgetMs: keeps finite non-negative budgets", () => {
	expect(normalizeBudgetMs({ budget: Duration.milliseconds(0) })).toBe(0);
	expect(normalizeBudgetMs({ budget: Duration.milliseconds(250) })).toBe(250);
});

test("normalizeBudgetMs: clamps malformed and negative budgets to zero", () => {
	expect(normalizeBudgetMs({ budget: Duration.milliseconds(Number.NaN) })).toBe(0);
	expect(normalizeBudgetMs({ budget: Duration.milliseconds(Number.NEGATIVE_INFINITY) })).toBe(0);
	expect(normalizeBudgetMs({ budget: Duration.milliseconds(-5) })).toBe(0);
});

test("normalizeBudgetMs: preserves +Infinity as an unbounded budget", () => {
	expect(normalizeBudgetMs({ budget: Duration.milliseconds(Number.POSITIVE_INFINITY) })).toBe(Number.POSITIVE_INFINITY);
});

test("shouldStopRetrying: a NaN budget normalized to zero stops retries after the first attempt", () => {
	const budgetMs = normalizeBudgetMs({ budget: Duration.milliseconds(Number.NaN) });

	expect(shouldStopRetrying(Date.now(), 0, budgetMs)).toBe(true);
	expect(shouldStopRetrying(Date.now(), 10, budgetMs)).toBe(true);
	expect(shouldStopRetrying(Date.now() - 1_000, 0, budgetMs)).toBe(true);
});

test("shouldStopRetrying: a zero budget is exhausted for a zero-delay retry in the starting millisecond", () => {
	const now = Date.now();

	expect(shouldStopRetrying(now, 0, 0)).toBe(true);
	expect(shouldStopRetrying(now - 5, 0, 0)).toBe(true);
});

test("shouldStopRetrying: a positive budget measures elapsed time plus the next delay", () => {
	const now = Date.now();

	expect(shouldStopRetrying(now, 0, 1_000)).toBe(false);
	expect(shouldStopRetrying(now - 1_001, 0, 1_000)).toBe(true);
	expect(shouldStopRetrying(now, 1_001, 1_000)).toBe(true);
});

test("shouldStopRetrying: an infinite budget never exhausts and an absent budget never exhausts", () => {
	expect(shouldStopRetrying(Date.now(), 0, Number.POSITIVE_INFINITY)).toBe(false);
	expect(shouldStopRetrying(Date.now() - 1_000_000, 1_000_000, Number.POSITIVE_INFINITY)).toBe(false);
	expect(shouldStopRetrying(Date.now(), 0, undefined)).toBe(false);
	expect(shouldStopRetrying(Date.now() - 1_000_000, 1_000_000, undefined)).toBe(false);
});

test("shouldStopRetrying: any non-finite delay is never scheduled, with or without a budget", () => {
	const now = Date.now();

	expect(shouldStopRetrying(now, Number.POSITIVE_INFINITY, undefined)).toBe(true);
	expect(shouldStopRetrying(now, Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY)).toBe(true);
	expect(shouldStopRetrying(now, Number.POSITIVE_INFINITY, 1_000)).toBe(true);
	expect(shouldStopRetrying(now, Number.NaN, undefined)).toBe(true);
	expect(shouldStopRetrying(now, Number.NEGATIVE_INFINITY, undefined)).toBe(true);
});

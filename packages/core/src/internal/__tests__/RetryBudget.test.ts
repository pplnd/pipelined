import { expect, test } from "vitest";
import { Duration } from "../../Types/Duration.ts";
import { isBudgetExhausted, normalizeBudgetMs } from "../RetryBudget.ts";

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

test("isBudgetExhausted: a NaN budget normalized to zero stops retries after the first attempt", () => {
	const budgetMs = normalizeBudgetMs({ budget: Duration.milliseconds(Number.NaN) });

	expect(isBudgetExhausted(Date.now(), 10, budgetMs)).toBe(true);
	expect(isBudgetExhausted(Date.now() - 1_000, 0, budgetMs)).toBe(true);
});

test("isBudgetExhausted: an infinite budget never exhausts and an absent budget never exhausts", () => {
	expect(isBudgetExhausted(Date.now() - 1_000_000, 1_000_000, Number.POSITIVE_INFINITY)).toBe(false);
	expect(isBudgetExhausted(Date.now() - 1_000_000, 1_000_000, undefined)).toBe(false);
});

import { Duration } from "../Types/Duration.ts";
import { toNonNegativeMs } from "./Numbers.ts";

/**
 * Normalizes a retry policy's optional budget to milliseconds: `undefined` when absent,
 * clamped to zero for negative values, `NaN`, and `-Infinity`, and `+Infinity` when unbounded.
 */
export const normalizeBudgetMs = (policy: { readonly budget?: Duration; }): number | undefined =>
	policy.budget === undefined ? undefined : toNonNegativeMs(Duration.to.milliseconds(policy.budget));

/**
 * Whether the retry sequence must stop with the current error instead of scheduling another
 * attempt after `nextDelayMs`. A non-finite delay — `Infinity` from an unbounded delay or an
 * exponential overflow, `NaN`, or `-Infinity` — never schedules a timer, so the caller settles
 * with the current failure. Otherwise scheduling stops once the time spent since `startedAt`
 * plus the next delay would exceed the budget. A missing or infinite budget never exhausts; a
 * zero budget is exhausted before any retry, even at zero delay in the starting millisecond.
 */
export const shouldStopRetrying = (startedAt: number, nextDelayMs: number, budgetMs: number | undefined): boolean =>
	!Number.isFinite(nextDelayMs)
	|| (budgetMs !== undefined && (budgetMs === 0 || Date.now() - startedAt + nextDelayMs > budgetMs));

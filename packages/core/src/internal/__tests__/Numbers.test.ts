import { expect, test } from "vitest";
import {
	toBoundedCount,
	toFiniteCount,
	toNonNegativeMs,
	toOptionalTimerMs,
	toOptionalWindowMs,
	toPositiveInteger,
} from "../Numbers.ts";

test("toBoundedCount: clamps invalid, fractional, and oversized values", () => {
	expect(toBoundedCount(Number.NaN, 10)).toBe(0);
	expect(toBoundedCount(-1, 10)).toBe(0);
	expect(toBoundedCount(1.9, 10)).toBe(1);
	expect(toBoundedCount(Number.POSITIVE_INFINITY, 10)).toBe(10);
	expect(toBoundedCount(50, 10)).toBe(10);
});

test("toPositiveInteger: rejects invalid sizes", () => {
	expect(toPositiveInteger(1)).toBe(1);
	expect(toPositiveInteger(1.5)).toBeUndefined();
	expect(toPositiveInteger(0)).toBeUndefined();
	expect(toPositiveInteger(Number.NaN)).toBeUndefined();
});

test("toFiniteCount: falls back for non-finite targets", () => {
	expect(toFiniteCount(5.9, 2)).toBe(5);
	expect(toFiniteCount(-1, 2)).toBe(0);
	expect(toFiniteCount(Number.NaN, 2)).toBe(2);
	expect(toFiniteCount(Number.POSITIVE_INFINITY, 2)).toBe(2);
});

test("toNonNegativeMs: clamps malformed and negative values while preserving +Infinity", () => {
	expect(toNonNegativeMs(Number.NaN)).toBe(0);
	expect(toNonNegativeMs(Number.NEGATIVE_INFINITY)).toBe(0);
	expect(toNonNegativeMs(-5)).toBe(0);
	expect(toNonNegativeMs(0)).toBe(0);
	expect(toNonNegativeMs(12.5)).toBe(12.5);
	expect(toNonNegativeMs(Number.POSITIVE_INFINITY)).toBe(Number.POSITIVE_INFINITY);
});

test("toOptionalTimerMs: omitted and +Infinity disable the timer, malformed and negative clamp to zero", () => {
	expect(toOptionalTimerMs(undefined)).toBeUndefined();
	expect(toOptionalTimerMs(Number.POSITIVE_INFINITY)).toBeUndefined();
	expect(toOptionalTimerMs(Number.NaN)).toBe(0);
	expect(toOptionalTimerMs(Number.NEGATIVE_INFINITY)).toBe(0);
	expect(toOptionalTimerMs(-5)).toBe(0);
	expect(toOptionalTimerMs(0)).toBe(0);
	expect(toOptionalTimerMs(250)).toBe(250);
});

test("toOptionalWindowMs: omitted disables windowed mode while +Infinity keeps it active", () => {
	expect(toOptionalWindowMs(undefined)).toBeUndefined();
	expect(toOptionalWindowMs(Number.POSITIVE_INFINITY)).toBe(Number.POSITIVE_INFINITY);
	expect(toOptionalWindowMs(Number.NaN)).toBe(0);
	expect(toOptionalWindowMs(Number.NEGATIVE_INFINITY)).toBe(0);
	expect(toOptionalWindowMs(-5)).toBe(0);
	expect(toOptionalWindowMs(0)).toBe(0);
	expect(toOptionalWindowMs(250)).toBe(250);
});

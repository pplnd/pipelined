/**
 * Normalizes a count or target length to an integer within `[0, upperBound]`.
 * `Infinity` means "use the whole available range"; `NaN` and negatives mean zero.
 */
export const toBoundedCount = (value: number, upperBound: number): number => {
	if (Number.isNaN(value) || value <= 0) {
		return 0;
	}
	if (value === Number.POSITIVE_INFINITY) {
		return upperBound;
	}
	return Math.min(Math.floor(value), upperBound);
};

/** Returns `value` only when it is a positive integer. */
export const toPositiveInteger = (value: number): number | undefined =>
	Number.isInteger(value) && value > 0 ? value : undefined;

/** Normalizes a finite non-negative integer, falling back for `NaN`/`Infinity`. */
export const toFiniteCount = (value: number, fallback: number): number =>
	Number.isFinite(value) ? Math.max(0, Math.floor(value)) : fallback;

/**
 * Normalizes a millisecond duration for timing configuration. Negative values, `NaN`, and
 * `-Infinity` clamp to `0`; `+Infinity` is preserved to mean "no bound".
 */
export const toNonNegativeMs = (value: number): number => Number.isNaN(value) ? 0 : Math.max(0, value);

/**
 * Normalizes an optional millisecond timer bound. An absent bound and `+Infinity` both mean the
 * timer never fires (`undefined`); negative values, `NaN`, and `-Infinity` clamp to `0`.
 */
export const toOptionalTimerMs = (value: number | undefined): number | undefined => {
	if (value === undefined) {
		return undefined;
	}
	const normalized = toNonNegativeMs(value);
	return normalized === Number.POSITIVE_INFINITY ? undefined : normalized;
};

/**
 * Normalizes an optional millisecond sliding window. Absent means windowed accounting is off
 * (`undefined`), while `+Infinity` keeps windowed accounting with no failure ever aging out;
 * negative values, `NaN`, and `-Infinity` clamp to `0`.
 */
export const toOptionalWindowMs = (value: number | undefined): number | undefined =>
	value === undefined ? undefined : toNonNegativeMs(value);

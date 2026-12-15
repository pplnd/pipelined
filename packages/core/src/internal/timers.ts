/** The largest delay a JavaScript timer accepts before Node/WHATWG clamps it to 1 ms. */
export const MAX_TIMER_MS = 2_147_483_647;

/**
 * Schedules `fire` once after `milliseconds` elapses, chaining native timers when a finite delay
 * exceeds the platform maximum. Returns an idempotent cancel function that clears the pending
 * timer and suppresses the callback.
 *
 * Invalid and non-positive delays fire on the next tick; positive infinity uses the platform
 * maximum. A finite delay above the platform maximum is honored at full length against a
 * monotonic deadline.
 */
export const scheduleTimer = (milliseconds: number, fire: () => void, stepCap: number = MAX_TIMER_MS): () => void => {
	const total = Number.isFinite(milliseconds)
		? Math.max(0, Math.floor(milliseconds))
		: milliseconds === Number.POSITIVE_INFINITY
		? MAX_TIMER_MS
		: 0;
	const deadline = performance.now() + total;
	let timer: ReturnType<typeof setTimeout> | undefined;
	const tick = (): void => {
		const remaining = deadline - performance.now();
		if (remaining > 0 && total > stepCap) {
			timer = setTimeout(tick, Math.min(Math.ceil(remaining), stepCap));
			return;
		}
		timer = undefined;
		fire();
	};
	timer = setTimeout(tick, Math.min(total, stepCap));
	return () => {
		if (timer !== undefined) {
			clearTimeout(timer);
			timer = undefined;
		}
	};
};

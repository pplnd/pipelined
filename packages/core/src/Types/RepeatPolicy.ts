import type { Maybe } from "../Core/Maybe.ts";
import { Duration } from "./Duration.ts";

/**
 * An immutable policy describing how a lifetime repeats after successful attempts.
 *
 * Two cadences exist. `spacing` waits `every` after each attempt settles, so the effective
 * interval is at least `every` and attempts can never overlap. `cadence` aligns attempt starts
 * to multiples of `every` measured from the lifetime's start; a tick that passed during a long
 * attempt is skipped, and the next attempt starts at the next grid boundary.
 *
 * Engines stay the clock owners: the policy is data, and the engine measures the lifetime's
 * elapsed time and arms the next attempt.
 *
 * @see {@link RetryPolicy} to repeat failed attempts under backoff instead of after successes.
 * @see {@link TimeoutPolicy} to bound one attempt's runtime.
 *
 * @example
 * ```ts
 * const flusher = Supervisor.make(flushMetrics, {
 *   restart: RetryPolicy.exponential({ attempts: 3, initial: Duration.seconds(1) }),
 *   repeat: RepeatPolicy.spacing({ every: Duration.seconds(30), jitter: true }),
 * });
 * ```
 */
export type RepeatPolicy = {
	/**
	 * Delay before the next attempt. `tick` counts the successful attempts already completed
	 * (the first repeat decision is tick 1); `elapsed` is the time since the lifetime started.
	 *
	 * Return `None` to schedule no repeat: the lifetime completes as `Stopped("completed")`
	 * with the current success. A zero delay is a real immediate repeat, distinct from the
	 * `None` no-repeat signal.
	 */
	readonly getDelay: (tick: RepeatPolicy.Tick) => Maybe<Duration>;
};

export namespace RepeatPolicy {
	/**
	 * The scheduling context for the next repeat delay: how many successful attempts already
	 * completed, and how long the lifetime has been running.
	 */
	export type Tick = { readonly tick: number; readonly elapsed: Duration; };
}

const isValidPeriod = (every: Duration): number | null => {
	const ms = Duration.to.milliseconds(every);
	return Number.isFinite(ms) && ms > 0 ? ms : null;
};

export const RepeatPolicy = {
	/**
	 * Repeats `every` after each attempt settles.
	 *
	 * The effective interval is at least `every`, and attempts can never overlap because the
	 * delay starts only once the current attempt has finished. `jitter: true` spreads each delay
	 * uniformly across `[every × 0.5, every)` so a fleet of identical jobs does not tick in
	 * lockstep. A non-finite or non-positive `every` returns `None` (no repeat) — the lifetime
	 * completes after the first successful attempt.
	 *
	 * @example
	 * ```ts
	 * RepeatPolicy.spacing({ every: Duration.minutes(5), jitter: true });
	 * ```
	 */
	spacing: (options: { readonly every: Duration; readonly jitter?: boolean; }): RepeatPolicy => {
		const everyMs = isValidPeriod(options.every);
		const jitter = options.jitter ?? false;
		return {
			getDelay: () => {
				if (everyMs === null) { return { kind: "None" }; }
				const ms = jitter ? everyMs / 2 + Math.random() * (everyMs / 2) : everyMs;
				return { kind: "Some", value: Duration.milliseconds(ms) };
			},
		};
	},

	/**
	 * Aligns attempt starts to multiples of `every` measured from the lifetime's start.
	 *
	 * A tick that passed during a long attempt is skipped: the next attempt starts at the next
	 * grid boundary instead of catching up in a burst or reusing a consumed boundary.
	 * `jitter: true` offsets the grid by a fixed random phase within one period for this policy
	 * instance, desyncing fleets while preserving alignment. A non-finite or non-positive `every`
	 * returns `None` (no repeat) — the lifetime completes after the first successful attempt.
	 *
	 * @example
	 * ```ts
	 * RepeatPolicy.cadence({ every: Duration.minutes(5) });
	 * ```
	 */
	cadence: (options: { readonly every: Duration; readonly jitter?: boolean; }): RepeatPolicy => {
		const everyMs = isValidPeriod(options.every);
		const anchorOffsetMs = everyMs !== null && (options.jitter ?? false) ? Math.random() * everyMs : 0;
		return {
			getDelay: ({ elapsed }) => {
				if (everyMs === null) { return { kind: "None" }; }
				const elapsedMs = Duration.to.milliseconds(elapsed);
				const relative = elapsedMs - anchorOffsetMs;
				const periods = relative < 0 ? 0 : Math.floor(relative / everyMs) + 1;
				const target = anchorOffsetMs + periods * everyMs;
				const delay = target - elapsedMs;
				return { kind: "Some", value: Duration.milliseconds(Math.ceil(delay)) };
			},
		};
	},
};

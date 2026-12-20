import type { Duration, Op } from "@pplnd/core";
import { useEffect } from "react";
import { useDepsRevision } from "./useDepsRevision.ts";

/**
 * Binds `manager.poll` to the component lifecycle: starts polling on mount, stops on
 * unmount, and re-polls (stop + restart) when the interval or the run arguments change.
 *
 * This is a thin lifecycle bracket — no new scheduling logic. The manager's poll owns the
 * absolute-boundary monotonic clock, timer hygiene, and the underlying strategy. State
 * observation composes through {@link useOp} on the same manager: `useOp` renders,
 * `useOpPoll` drives.
 *
 * @see {@link useOp} to observe the polled runs' state union.
 *
 * @example
 * ```tsx
 * const metricsManager = Op.interpret(metricsOp, { strategy: "restartable" });
 *
 * function MetricsPanel({ clusterId }: { clusterId: string }) {
 *   useOpPoll(metricsManager, { every: Duration.seconds(30) }, clusterId);
 *   const { state } = useOp(metricsManager);
 *
 *   return Op.Outcome.is.ok(state) ? <Table rows={state.value} /> : <Spinner />;
 * }
 * ```
 */
export function useOpPoll<Args extends readonly unknown[], E, A, S extends Op.State<E, A>>(
	manager: Op.Manager<Args, E, A, S>,
	options: useOpPoll.Options,
	...args: Args
): void;
export function useOpPoll<Args extends readonly unknown[], K, E, PerKeyS>(
	manager: Op.KeyedManager<Args, K, E, PerKeyS>,
	options: useOpPoll.Options,
	...args: Args
): void;
// Overload-dispatch seam: the public overloads keep each call site's manager typing exact.
export function useOpPoll<Args extends readonly unknown[]>(
	manager:
		| Op.Manager<Args, unknown, unknown, Op.State<unknown, unknown>>
		| Op.KeyedManager<Args, unknown, unknown, unknown>,
	options: useOpPoll.Options,
	...args: Args
): void {
	const { every, deps } = options;
	const watched = deps ?? args;
	const revision = useDepsRevision(watched);
	useEffect(
		() => manager.poll({ every })(...args),
		// The revision changes whenever the watched values (explicit deps, or the args tuple)
		// change, including an arity change; the array shape stays fixed.
		[manager, every, revision],
	);
}

export namespace useOpPoll {
	/**
	 * Options for {@link useOpPoll}.
	 */
	export type Options = {
		/**
		 * The repeat interval. Boundaries are absolute positions on a monotonic clock inside the
		 * manager, so timer jitter never accumulates. Non-finite, zero, or negative values
		 * schedule no repeat — the initial run still executes.
		 */
		readonly every: Duration;
		/**
		 * Values that stop and restart the schedule when they change, like `useLoad`'s `deps`
		 * (compared with `Object.is`). Defaults to the run arguments themselves — pass an explicit
		 * `deps` array when the arguments contain fresh object or array identities per render.
		 */
		readonly deps?: readonly unknown[];
	};
}

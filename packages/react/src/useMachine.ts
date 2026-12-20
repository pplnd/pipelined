import { Machine, type Machine as MachineType } from "@pplnd/core";
import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Owns a `Machine` actor for the component's lifetime.
 *
 * The machine definition is a plain record built in `Component.state.ts`; only
 * interpretation happens here. The actor is created in the mount effect — entry hooks and
 * bus subscriptions run inside a properly paired lifecycle, so StrictMode's
 * mount → unmount → remount produces entry → exit → entry with every actor aborted exactly
 * once (creating the actor during render would leak the double-invoked initializer's actor).
 * On unmount the actor is aborted and its subscription dropped.
 *
 * `send` returns the resulting state. Callbacks must not throw: an exception from a
 * transition, entry, exit, cleanup, or subscriber callback propagates out of `send` while the
 * actor stays running and consistent for later events. A throwing initial entry propagates out
 * of the mount effect.
 *
 * This is the deliberate exception to the binding rule: per-instance state (a modal, a
 * dropdown, one form) MUST be created per mount and torn down with the component. The hook
 * takes only `initial` (and an optional diagnostic `id`) — cross-machine event wiring is a
 * module-scope concern: interpret with `bus` in `Component.state.ts` and bind with
 * {@link useActor} instead.
 *
 * @see {@link useActor} for subscription-only binding to an externally-owned actor.
 *
 * @example
 * ```tsx
 * const checkoutMachine = Machine.make<CheckoutState, CheckoutEvents>({
 *   idle: { on: { SUBMIT: () => Machine.state("authorizing") } },
 *   // ...
 * });
 *
 * function PaymentPanel() {
 *   const { state, send } = useMachine(checkoutMachine, { initial: Machine.state("idle") });
 *
 *   return Machine.match(state, {
 *     idle: () => <Button onClick={() => send({ kind: "SUBMIT", value: undefined })} />,
 *     authorizing: () => <Spinner />,
 *     authorized: ({ value: { token } }) => <Receipt token={token} />,
 *     rejected: ({ value: { reason } }) => <RetryNotice reason={reason} />,
 *   });
 * }
 * ```
 */
export function useMachine<States extends { readonly kind: string; }, Events extends Record<string, unknown>>(
	machine: MachineType<States, Events>,
	options: useMachine.Options<States>,
): useMachine.Result<States, Events> {
	const [state, setState] = useState<States>(options.initial);
	// The definition is frozen at mount: re-creating the actor on definition identity churn
	// would replay entry hooks; a changed initial state is a remount concern (`key`).
	const definitionRef = useRef({ machine, options });
	const actorRef = useRef<MachineType.Actor<States, Events> | null>(null);
	const pendingRef = useRef<MachineType.EventMessage<Events>[]>([]);

	useEffect(() => {
		const { initial, id } = definitionRef.current.options;
		const actor = Machine.interpret(definitionRef.current.machine, { initial, id });
		actorRef.current = actor;
		const unsubscribe = actor.subscribe((next) => {
			setState(next);
		});
		// Entry hooks may have transitioned the machine away from the initial state during
		// interpretation; adopt the actor's settled state as the rendered one.
		setState(actor.getState());
		// Deliver events sent before the actor started, in order. Each delivery notifies the
		// subscriber above, so the component re-renders through the transitions. The queue is
		// retained so an aborted StrictMode mount can replay it into the surviving actor.
		const queued = pendingRef.current;
		pendingRef.current = [];
		for (const event of queued) {
			actor.send(event);
		}
		return () => {
			actorRef.current = null;
			unsubscribe();
			actor.abort();
			// StrictMode aborts the first actor and remounts; events drained into that discarded
			// actor must reach the surviving one, so put them back at the head of the queue.
			pendingRef.current = [...queued, ...pendingRef.current];
		};
	}, []);

	const send = useCallback((event: MachineType.EventMessage<Events>): States => {
		const actor = actorRef.current;
		if (actor === null) {
			pendingRef.current.push(event);
			return definitionRef.current.options.initial;
		}
		return actor.send(event);
	}, []);

	return { state, send };
}

export namespace useMachine {
	/** Options for {@link useMachine}: the initial state and an optional diagnostic id. */
	export type Options<States extends { readonly kind: string; } = { readonly kind: string; }> = {
		/** Initial state for the per-instance actor. */
		readonly initial: States;
		/** Optional diagnostic identifier for the actor instance. */
		readonly id?: string;
	};

	/**
	 * The bound per-instance machine: the current variant state with its guaranteed payload, and
	 * a stable typed `send`.
	 */
	export type Result<States extends { readonly kind: string; }, Events extends Record<string, unknown>> = {
		/**
		 * The machine's current variant state — payloads are guaranteed per variant, so render
		 * reads them directly via `Machine.match` with no null-guards.
		 */
		readonly state: States;
		/**
		 * Stable pass-through to `actor.send` — the actor's canonical `{ kind, value }` event
		 * message shape. Events sent before the actor has started (a child effect firing before
		 * the mount effect) are queued and processed in order when the actor starts. A callback
		 * that throws propagates its exception to the caller while the actor stays consistent.
		 */
		readonly send: (event: MachineType.EventMessage<Events>) => States;
	};
}

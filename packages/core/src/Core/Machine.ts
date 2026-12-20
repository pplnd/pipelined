import { EventBus } from "./EventBus.ts";

// =============================================================================
// Phantom Brand Symbols
// =============================================================================
declare const _targetsBrand: unique symbol;
declare const _statesBrand: unique symbol;

// =============================================================================
// Types
// =============================================================================

/**
 * A named state, with an optional value and allowed destination kinds.
 *
 * `AllowedTargets` restricts transition handlers at compile time. A handler can also return its
 * current state, and an unhandled event leaves the state unchanged.
 *
 * @example
 * ```ts
 * type AuthState =
 *   | Machine.State<"loggedOut", void, "authenticating">
 *   | Machine.State<"authenticating", { readonly email: string }, "authenticated" | "failed">
 *   | Machine.State<"authenticated", { readonly token: string }, "loggedOut">
 *   | Machine.State<"failed", { readonly error: string }, "authenticating" | "loggedOut">;
 * ```
 */
/**
 * A transition table describing named states and their event handlers.
 *
 * @example
 * ```ts
 * type Session =
 *   | Machine.State<"loggedOut", void, "active">
 *   | Machine.State<"active", { readonly user: string }, "loggedOut">;
 *
 * type SessionEvents = { LOGIN: { readonly user: string }; LOGOUT: void };
 *
 * const sessionMachine = Machine.make<Session, SessionEvents>({
 *   loggedOut: { on: { LOGIN: (_state, { user }) => Machine.state("active", { user }) } },
 *   active: { on: { LOGOUT: () => Machine.state("loggedOut") } },
 * });
 * ```
 */
export type Machine<
	States
		extends ([any] extends [void] ? { readonly kind: string; } & { readonly [_targetsBrand]?: (target: never) => void; }
			: { readonly kind: string; } & { readonly value: any; } & { readonly [_targetsBrand]?: (target: never) => void; }),
	Events extends Record<string, unknown>,
> = {
	readonly [Symbol.toStringTag]?: string;
	readonly states: Machine.TransitionTable<States, Events>;
	// Contravariant witness of the machine's state union. A fragment requirement written as
	// `RequiresStates<AllStates>` is satisfied only when every requested state is one of `States`,
	// and the witness survives generic wrappers where a conditional subset test cannot defer.
	// `NoInfer` keeps a requirement-driven call from inferring `States` off the witness itself.
	readonly [_statesBrand]?: (state: NoInfer<States>) => void;
};

// =============================================================================
// Helper Functions
// =============================================================================

function makeState<Kind extends string>(kind: Kind): Machine.State<Kind, void, string>;
function makeState<Kind extends string, Data>(kind: Kind, value: Data): Machine.State<Kind, Data, string>;
function makeState<Kind extends string, Data = void>(kind: Kind, value?: Data): Machine.State<Kind, Data, string> {
	return (arguments.length > 1 ? { kind, value } : { kind }) as unknown as Machine.State<Kind, Data, string>;
}

// =============================================================================
// Module Namespace and Const Literal
// =============================================================================

export namespace Machine {
	/** A machine state value: the declared `kind` plus that state's payload. */
	export type State<Kind extends string, Data = void, AllowedTargets extends string = string> = [Data] extends [void]
		? { readonly kind: Kind; } & { readonly [_targetsBrand]?: (target: AllowedTargets) => void; }
		: { readonly kind: Kind; } & { readonly value: Data; } & {
			readonly [_targetsBrand]?: (target: AllowedTargets) => void;
		};

	/**
	 * A partial transition-table fragment for compositional machines.
	 *
	 * A fragment declares handlers for the events its block provides, attached onto its own
	 * states (full state and payload typing) or onto states provided by earlier blocks
	 * (payload-typed `on` handlers; a prior state's payload is readable when it is listed in
	 * `AllStates`, and an attach handler may always return its own state to self-loop). Owned-state
	 * handlers return only the fragment's states or states listed in `AllStates`; a block that
	 * transitions to a state provided by an earlier block names those target states in `AllStates`,
	 * and `Machine.merge`/`Machine.block` reject a fragment naming a state the accumulated machine
	 * does not provide. Fragments are combined with `Machine.merge` and chained through `pipe` —
	 * each builder constrains the accumulated machine's events and required states, so omitting an
	 * earlier step fails at that pipe position.
	 *
	 * @see {@link Machine.merge} to apply a fragment to a machine.
	 * @example
	 * ```ts
	 * const withPayment = <States extends Machine.State<string>, Events extends { readonly RESET: void }>(
	 *   machine: Machine<States, Events> & Machine.RequiresStates<Machine.State<"halted">>,
	 * ): Machine<States | PayingState | FaultState, Events & PaymentEvents> =>
	 *   Machine.merge(
	 *     machine,
	 *     Machine.fragment<
	 *       PayingState | FaultState,
	 *       PaymentEvents & { readonly RESET: void },
	 *       Machine.State<"halted">
	 *     >({
	 *       selecting: { on: { CARD_INSERTED: () => Machine.state("paying", { session: "t-1" }) } },
	 *       paying: { on: { PAYMENT_APPROVED: () => Machine.state("paying", { session: "approved" }) } },
	 *       fault: { on: { RESET: () => Machine.state("halted") } },
	 *     }),
	 *   );
	 * ```
	 */
	export type Fragment<
		LocalStates
			extends ([any] extends [void] ? { readonly kind: string; } & { readonly [_targetsBrand]?: (target: never) => void; }
				: { readonly kind: string; } & { readonly value: any; } & { readonly [_targetsBrand]?: (target: never) => void; }),
		Events extends Record<string, unknown>,
		AllStates
			extends ([any] extends [void] ? { readonly kind: string; } & { readonly [_targetsBrand]?: (target: never) => void; }
				: { readonly kind: string; } & { readonly value: any; } & { readonly [_targetsBrand]?: (target: never) => void; }) =
				never,
	> =
		& {
			readonly [K in LocalStates["kind"]]?: {
				readonly on?: {
					readonly [E in keyof Events & string]?: (
						state: Extract<LocalStates, { readonly kind: K; }>,
						payload: Events[E],
					) =>
						| Extract<
							LocalStates | AllStates,
							{
								readonly kind: NonNullable<
									Extract<LocalStates, { readonly kind: K; }> extends infer State
										? State extends { readonly [_targetsBrand]?: (target: infer Target) => void; } ? Target : string
										: string
								>;
							}
						>
						| Extract<LocalStates, { readonly kind: K; }>;
				};
				readonly entry?: (
					state: Extract<LocalStates, { readonly kind: K; }>,
					context: {
						readonly send: (
							event: {
								[EventKey in keyof Events & string]: undefined extends Events[EventKey]
									? { readonly kind: EventKey; } & { readonly value?: Events[EventKey]; }
									: [Events[EventKey]] extends [void] ? { readonly kind: EventKey; } & { readonly value?: void; }
									: { readonly kind: EventKey; } & { readonly value: Events[EventKey]; };
							}[keyof Events & string],
						) => void;
						readonly signal: AbortSignal;
					},
				) => void | (() => void);
				readonly exit?: (state: Extract<LocalStates, { readonly kind: K; }>) => void;
			};
		}
		// Attach handlers on a prior state named in `AllStates` receive that state and its payload.
		& {
			readonly [K in Exclude<AllStates["kind"], LocalStates["kind"]>]?: {
				readonly on?: {
					readonly [E in keyof Events & string]?: (
						state: Extract<AllStates, { readonly kind: K; }>,
						payload: Events[E],
					) => LocalStates | AllStates;
				};
				readonly entry?: (state: never, context: never) => void | (() => void);
				readonly exit?: (state: never) => void;
			};
		}
		// Any other attached state keeps `state: never`, and may self-loop by returning its own kind.
		& {
			readonly [K in string]?: {
				readonly on?: {
					readonly [E in keyof Events & string]?: (
						state: never,
						payload: Events[E],
					) =>
						| LocalStates
						| AllStates
						| ([void] extends [void] ? { readonly kind: K; } & { readonly [_targetsBrand]?: (target: string) => void; }
							: { readonly kind: K; } & { readonly value: void; } & { readonly [_targetsBrand]?: (target: string) => void; });
				};
				readonly entry?: (state: never, context: never) => void | (() => void);
				readonly exit?: (state: never) => void;
			};
		};

	/**
	 * Machine-side precondition for composing a fragment whose handlers transition back to states an
	 * earlier block provided: every state in the fragment's `AllStates` must be a state the
	 * accumulated machine already provides. `Machine.merge` and `Machine.block` impose this on the
	 * fragment they receive; name it on the machine parameter when typing a generic builder that
	 * calls `Machine.merge` directly.
	 */
	export type RequiresStates<
		AllStates
			extends ([any] extends [void] ? { readonly kind: string; } & { readonly [_targetsBrand]?: (target: never) => void; }
				: { readonly kind: string; } & { readonly value: any; } & { readonly [_targetsBrand]?: (target: never) => void; }),
	> = { readonly [_statesBrand]?: (state: NoInfer<AllStates>) => void; };

	/** A machine event value, discriminated by its `kind` with the payload under `value`. */
	export type EventMessage<Events extends Record<string, unknown>> = {
		[EventKey in keyof Events & string]: undefined extends Events[EventKey]
			? { readonly kind: EventKey; } & { readonly value?: Events[EventKey]; }
			: [Events[EventKey]] extends [void] ? { readonly kind: EventKey; } & { readonly value?: void; }
			: { readonly kind: EventKey; } & { readonly value: Events[EventKey]; };
	}[keyof Events & string];

	/** Computes the next state for one event in one state; returns the current state to stay put. */
	export type TransitionHandler<
		S extends ([any] extends [void] ? { readonly kind: string; } & { readonly [_targetsBrand]?: (target: never) => void; }
			: { readonly kind: string; } & { readonly value: any; } & { readonly [_targetsBrand]?: (target: never) => void; }),
		Payload,
		States
			extends ([any] extends [void] ? { readonly kind: string; } & { readonly [_targetsBrand]?: (target: never) => void; }
				: { readonly kind: string; } & { readonly value: any; } & { readonly [_targetsBrand]?: (target: never) => void; }),
	> = (
		state: S,
		payload: Payload,
	) =>
		| Extract<
			States,
			{
				readonly kind: NonNullable<
					S extends { readonly [_targetsBrand]?: (target: infer Target) => void; } ? Target : string
				>;
			}
		>
		| S;

	/**
	 * Context given to entry effects: `send` for in-state events and a scoped `signal`.
	 *
	 * `send` delivers an event to the actor while the current entry is active and returns
	 * `void`. Calls after the state was left or the actor was aborted are ignored. A callback
	 * invoked by the event must not throw: an exception propagates out of `send` and stops the
	 * remaining callbacks for that event while leaving the actor consistent.
	 */
	export type EntryContext<Events extends Record<string, unknown>> = {
		/**
		 * Sends an event to the actor. Returns `void`; a callback that throws propagates its
		 * exception and stops the remaining callbacks for that event.
		 */
		readonly send: (
			event: {
				[EventKey in keyof Events & string]: undefined extends Events[EventKey]
					? { readonly kind: EventKey; } & { readonly value?: Events[EventKey]; }
					: [Events[EventKey]] extends [void] ? { readonly kind: EventKey; } & { readonly value?: void; }
					: { readonly kind: EventKey; } & { readonly value: Events[EventKey]; };
			}[keyof Events & string],
		) => void;
		/** Scoped signal aborted when the state is left or the actor is aborted. */
		readonly signal: AbortSignal;
	};

	/**
	 * Per-state configuration: transition handlers plus entry and exit effects.
	 *
	 * Callbacks must not throw. A throwing transition handler, entry hook, cleanup disposer,
	 * exit hook, or subscriber stops the remaining callbacks for that event, leaves the actor
	 * consistent, and propagates the exception to the caller.
	 */
	export type StateConfig<
		S extends ([any] extends [void] ? { readonly kind: string; } & { readonly [_targetsBrand]?: (target: never) => void; }
			: { readonly kind: string; } & { readonly value: any; } & { readonly [_targetsBrand]?: (target: never) => void; }),
		States
			extends ([any] extends [void] ? { readonly kind: string; } & { readonly [_targetsBrand]?: (target: never) => void; }
				: { readonly kind: string; } & { readonly value: any; } & { readonly [_targetsBrand]?: (target: never) => void; }),
		Events extends Record<string, unknown>,
	> = {
		readonly on?: {
			readonly [E in keyof Events & string]?: (
				state: S,
				payload: Events[E],
			) =>
				| Extract<
					States,
					{
						readonly kind: NonNullable<
							S extends { readonly [_targetsBrand]?: (target: infer Target) => void; } ? Target : string
						>;
					}
				>
				| S;
		};
		readonly entry?: (
			state: S,
			context: {
				readonly send: (
					event: {
						[EventKey in keyof Events & string]: undefined extends Events[EventKey]
							? { readonly kind: EventKey; } & { readonly value?: Events[EventKey]; }
							: [Events[EventKey]] extends [void] ? { readonly kind: EventKey; } & { readonly value?: void; }
							: { readonly kind: EventKey; } & { readonly value: Events[EventKey]; };
					}[keyof Events & string],
				) => void;
				readonly signal: AbortSignal;
			},
		) => void | (() => void);
		readonly exit?: (state: S) => void;
	};

	/** The states table of a machine definition, with one entry per state kind. */
	export type TransitionTable<
		States
			extends ([any] extends [void] ? { readonly kind: string; } & { readonly [_targetsBrand]?: (target: never) => void; }
				: { readonly kind: string; } & { readonly value: any; } & { readonly [_targetsBrand]?: (target: never) => void; }),
		Events extends Record<string, unknown>,
	> = {
		readonly [K in States["kind"]]: {
			readonly on?: {
				readonly [E in keyof Events & string]?: (
					state: Extract<States, { readonly kind: K; }>,
					payload: Events[E],
				) =>
					| Extract<
						States,
						{
							readonly kind: NonNullable<
								Extract<States, { readonly kind: K; }> extends infer State
									? State extends { readonly [_targetsBrand]?: (target: infer Target) => void; } ? Target : string
									: string
							>;
						}
					>
					| Extract<States, { readonly kind: K; }>;
			};
			readonly entry?: (
				state: Extract<States, { readonly kind: K; }>,
				context: {
					readonly send: (
						event: {
							[EventKey in keyof Events & string]: undefined extends Events[EventKey]
								? { readonly kind: EventKey; } & { readonly value?: Events[EventKey]; }
								: [Events[EventKey]] extends [void] ? { readonly kind: EventKey; } & { readonly value?: void; }
								: { readonly kind: EventKey; } & { readonly value: Events[EventKey]; };
						}[keyof Events & string],
					) => void;
					readonly signal: AbortSignal;
				},
			) => void | (() => void);
			readonly exit?: (state: Extract<States, { readonly kind: K; }>) => void;
		};
	};

	/** A running machine instance: holds the current state, accepts events, and notifies subscribers. */
	export type Actor<
		States
			extends ([any] extends [void] ? { readonly kind: string; } & { readonly [_targetsBrand]?: (target: never) => void; }
				: { readonly kind: string; } & { readonly value: any; } & { readonly [_targetsBrand]?: (target: never) => void; }),
		Events extends Record<string, unknown>,
	> = {
		/** Optional diagnostic identifier supplied to `Machine.interpret`. */
		readonly id?: string;
		readonly [Symbol.toStringTag]?: string;
		/** Returns the current active state. */
		readonly getState: () => States;
		/**
		 * Sends an event and returns the resulting state. Re-entrant sends are queued and return
		 * the current state before the queued event is processed.
		 *
		 * Callbacks must not throw. A throwing transition handler, listener, entry hook, cleanup
		 * disposer, or exit hook stops the remaining callbacks for that event, leaves the actor
		 * consistent, and propagates the exception to the caller of `send`.
		 */
		readonly send: (
			event: {
				[EventKey in keyof Events & string]: undefined extends Events[EventKey]
					? { readonly kind: EventKey; } & { readonly value?: Events[EventKey]; }
					: [Events[EventKey]] extends [void] ? { readonly kind: EventKey; } & { readonly value?: void; }
					: { readonly kind: EventKey; } & { readonly value: Events[EventKey]; };
			}[keyof Events & string],
		) => States;
		/**
		 * Subscribes to state changes and returns an unsubscribe function.
		 *
		 * Listener callbacks must not throw. A throwing listener stops delivery to the remaining
		 * listeners, skips the new state's entry hook, leaves the actor consistent, and
		 * propagates the exception to the caller that caused the transition (or escapes
		 * `EventBus.emit` for a bus-delivered event).
		 */
		readonly subscribe: (listener: (state: States) => void) => () => void;
		/**
		 * Stops the actor, aborts active state controllers, and runs exit cleanups.
		 *
		 * Cleanup disposers and exit hooks must not throw. A throwing callback finishes the
		 * remaining teardown bookkeeping (marks the actor stopped, clears the queue, disposes its
		 * bus subscription) and propagates the exception to the caller.
		 */
		readonly abort: () => void;
		readonly isRunning: () => boolean;
	};

	/** Options for `Machine.interpret`: the initial state, an optional id, and an optional event bus. */
	export type InterpretOptions<
		States
			extends ([any] extends [void] ? { readonly kind: string; } & { readonly [_targetsBrand]?: (target: never) => void; }
				: { readonly kind: string; } & { readonly value: any; } & { readonly [_targetsBrand]?: (target: never) => void; }) =
				([any] extends [void] ? { readonly kind: string; } & { readonly [_targetsBrand]?: (target: never) => void; }
					: { readonly kind: string; } & { readonly value: any; } & { readonly [_targetsBrand]?: (target: never) => void; }),
		Events extends Record<string, unknown> = Record<string, unknown>,
		BusEvents extends Record<string, unknown> = Events,
	> = { readonly initial: States; readonly id?: string; readonly bus?: EventBus<BusEvents>; };
}

// A stored matcher has no piped state to infer from, so `States` defaults to `never` and the
// matcher accepts only the state kinds its own case keys cover. When contextual typing supplies
// the piped state union, keys outside that union are mapped to `never` so inline extra cases are
// rejected instead of silently contributing unreachable return types.
function matchMachine<
	States
		extends ([any] extends [void] ? { readonly kind: string; } & { readonly [_targetsBrand]?: (target: never) => void; }
			: { readonly kind: string; } & { readonly value: any; } & { readonly [_targetsBrand]?: (target: never) => void; }) =
			never,
	const Cases extends {
		readonly [StateKind in States["kind"]]: (state: Extract<States, { readonly kind: StateKind; }>) => unknown;
	} = { readonly [StateKind in States["kind"]]: (state: Extract<States, { readonly kind: StateKind; }>) => unknown; },
>(
	cases:
		& Cases
		& { readonly [StateKind in States["kind"]]: (state: Extract<States, { readonly kind: StateKind; }>) => unknown; }
		& ([States] extends [never] ? unknown : { readonly [Key in Exclude<keyof Cases, States["kind"]>]: never; }),
): (
	state: [States] extends [never] ? { readonly kind: keyof Cases & string; } : States,
) => {
	readonly [CaseKey in keyof Cases]: Cases[CaseKey] extends infer Handler
		? Handler extends (state: any) => infer Return ? Return : never
		: never;
}[keyof Cases];
function matchMachine<
	States
		extends ([any] extends [void] ? { readonly kind: string; } & { readonly [_targetsBrand]?: (target: never) => void; }
			: { readonly kind: string; } & { readonly value: any; } & { readonly [_targetsBrand]?: (target: never) => void; }),
	R,
>(
	cases: { readonly [K in States["kind"]]: (state: Extract<States, { readonly kind: K; }>) => R; },
): (state: States) => R;
function matchMachine<
	States
		extends ([any] extends [void] ? { readonly kind: string; } & { readonly [_targetsBrand]?: (target: never) => void; }
			: { readonly kind: string; } & { readonly value: any; } & { readonly [_targetsBrand]?: (target: never) => void; }),
	const Cases extends {
		readonly [StateKind in States["kind"]]: (state: Extract<States, { readonly kind: StateKind; }>) => unknown;
	},
>(
	state: States,
	cases: Cases,
): {
	readonly [CaseKey in keyof Cases]: Cases[CaseKey] extends infer Handler
		? Handler extends (state: any) => infer Return ? Return : never
		: never;
}[keyof Cases];
function matchMachine(
	arg1:
		| ([any] extends [void] ? { readonly kind: string; } & { readonly [_targetsBrand]?: (target: never) => void; }
			: { readonly kind: string; } & { readonly value: any; } & { readonly [_targetsBrand]?: (target: never) => void; })
		| Record<string, (state: any) => unknown>,
	arg2?: Record<string, (state: any) => unknown>,
) {
	if (arg2 === undefined) {
		const cases = arg1 as Record<string, (state: any) => unknown>;
		return (
			state: [any] extends [void] ? { readonly kind: string; } & { readonly [_targetsBrand]?: (target: never) => void; }
				: { readonly kind: string; } & { readonly value: any; } & { readonly [_targetsBrand]?: (target: never) => void; },
		) => cases[state.kind](state);
	}
	const state =
		arg1 as ([any] extends [void] ? { readonly kind: string; } & { readonly [_targetsBrand]?: (target: never) => void; }
			: { readonly kind: string; } & { readonly value: any; } & { readonly [_targetsBrand]?: (target: never) => void; });
	return arg2[state.kind](state);
}

function interpretMachine<
	States
		extends ([any] extends [void] ? { readonly kind: string; } & { readonly [_targetsBrand]?: (target: never) => void; }
			: { readonly kind: string; } & { readonly value: any; } & { readonly [_targetsBrand]?: (target: never) => void; }),
	Events extends Record<string, unknown>,
>(
	machine: Machine<States, Events>,
	options: { readonly initial: States; readonly id?: string; readonly bus?: never; },
): Machine.Actor<States, Events>;

function interpretMachine<
	States
		extends ([any] extends [void] ? { readonly kind: string; } & { readonly [_targetsBrand]?: (target: never) => void; }
			: { readonly kind: string; } & { readonly value: any; } & { readonly [_targetsBrand]?: (target: never) => void; }),
	Events extends Record<string, unknown>,
	BusEvents extends Record<string, unknown> = Events,
>(
	machine: Machine<States, Events>,
	options:
		& { readonly initial: States; readonly id?: string; readonly bus?: EventBus<BusEvents>; }
		& ([keyof Events & keyof BusEvents & string] extends [never] ? never
			: {
				[Key in keyof Events & keyof BusEvents & string]: [BusEvents[Key]] extends [Events[Key]] ? never : Key;
			}[keyof Events & keyof BusEvents & string] extends never ? unknown
			: never),
): Machine.Actor<States, Events>;

function interpretMachine<
	States
		extends ([any] extends [void] ? { readonly kind: string; } & { readonly [_targetsBrand]?: (target: never) => void; }
			: { readonly kind: string; } & { readonly value: any; } & { readonly [_targetsBrand]?: (target: never) => void; }),
	Events extends Record<string, unknown>,
	BusEvents extends Record<string, unknown> = Events,
>(
	machine: Machine<States, Events>,
	options: { readonly initial: States; readonly id?: string; readonly bus?: EventBus<BusEvents>; },
): Machine.Actor<States, Events> {
	const actorId = options?.id;
	let currentState: States = options.initial;
	let isRunning = true;
	let generation = 0;
	let currentAbortController: AbortController | null = null;
	let currentCleanup: (() => void) | null = null;
	let stateEntered = false;
	let isEntering = false;
	let isProcessing = false;
	let busDisposer: (() => void) | null = null;

	const listeners = new Set<(state: States) => void>();
	const queue:
		({
			[EventKey in keyof Events & string]: undefined extends Events[EventKey]
				? { readonly kind: EventKey; } & { readonly value?: Events[EventKey]; }
				: [Events[EventKey]] extends [void] ? { readonly kind: EventKey; } & { readonly value?: void; }
				: { readonly kind: EventKey; } & { readonly value: Events[EventKey]; };
		}[keyof Events & string])[] = [];

	const runExitHook = (state: States): void => {
		const config = machine.states[state.kind as States["kind"]];
		if (config?.exit) {
			config.exit(state as any);
		}
	};

	const exitState = (state: States): void => {
		if (!stateEntered) { return; }
		stateEntered = false;
		const controller = currentAbortController;
		const cleanup = currentCleanup;
		currentAbortController = null;
		currentCleanup = null;
		controller?.abort();
		if (isEntering) {
			// An entry hook aborted the actor before returning its disposer. The disposer is
			// not available yet, so defer cleanup and exit until the entry returns and
			// `enterState` runs them in cleanup → exit order.
			return;
		}
		if (cleanup) {
			cleanup();
		}
		runExitHook(state);
	};

	const enterState = (
		state: States,
		currentGen: number,
		dispatch: (
			event: {
				[EventKey in keyof Events & string]: undefined extends Events[EventKey]
					? { readonly kind: EventKey; } & { readonly value?: Events[EventKey]; }
					: [Events[EventKey]] extends [void] ? { readonly kind: EventKey; } & { readonly value?: void; }
					: { readonly kind: EventKey; } & { readonly value: Events[EventKey]; };
			}[keyof Events & string],
		) => States,
	): void => {
		const controller = new AbortController();
		currentAbortController = controller;
		stateEntered = true;

		const config = machine.states[state.kind as States["kind"]];
		if (!config?.entry) {
			return;
		}

		const guardedSend = (
			event: {
				[EventKey in keyof Events & string]: undefined extends Events[EventKey]
					? { readonly kind: EventKey; } & { readonly value?: Events[EventKey]; }
					: [Events[EventKey]] extends [void] ? { readonly kind: EventKey; } & { readonly value?: void; }
					: { readonly kind: EventKey; } & { readonly value: Events[EventKey]; };
			}[keyof Events & string],
		): void => {
			if (!isRunning || currentGen !== generation || controller.signal.aborted) {
				return;
			}
			dispatch(event);
		};

		isEntering = true;
		let cleanup: (() => void) | undefined;
		try {
			const result = config.entry(state as any, { send: guardedSend, signal: controller.signal });
			cleanup = typeof result === "function" ? result : undefined;
		} finally {
			isEntering = false;
		}

		// An entry hook may abort the actor before returning its disposer. In that case
		// `exitState` deferred cleanup and the exit hook; replay them here in the documented
		// cleanup → exit order. Otherwise store the disposer for the next transition or abort.
		if (!isRunning) {
			if (cleanup !== undefined) {
				cleanup();
			}
			runExitHook(state);
		} else if (cleanup !== undefined) {
			currentCleanup = cleanup;
		}
	};

	const drain = (
		dispatch: (
			event: {
				[EventKey in keyof Events & string]: undefined extends Events[EventKey]
					? { readonly kind: EventKey; } & { readonly value?: Events[EventKey]; }
					: [Events[EventKey]] extends [void] ? { readonly kind: EventKey; } & { readonly value?: void; }
					: { readonly kind: EventKey; } & { readonly value: Events[EventKey]; };
			}[keyof Events & string],
		) => States,
	): States => {
		if (isProcessing) {
			return currentState;
		}

		isProcessing = true;
		try {
			while (queue.length > 0) {
				const nextEvent = queue.shift()!;
				const prevState = currentState;
				const nextState = Machine.transition(machine, nextEvent)(prevState);
				if (!isRunning) {
					break;
				}

				if (nextState !== prevState) {
					try {
						exitState(prevState);
					} catch (error) {
						// The exit bookkeeping already ran; advance to the next state without
						// listeners or entry, stop the drain, and propagate.
						currentState = nextState;
						generation++;
						throw error;
					}
					if (!isRunning) {
						break;
					}
					currentState = nextState;
					generation++;
					const currentGen = generation;

					for (const listener of [...listeners]) {
						if (!isRunning) { break; }
						if (listeners.has(listener)) {
							listener(nextState);
						}
					}

					if (isRunning) {
						enterState(nextState, currentGen, dispatch);
					}
				}
			}
		} finally {
			isProcessing = false;
		}

		return currentState;
	};
	const send = (
		event: {
			[EventKey in keyof Events & string]: undefined extends Events[EventKey]
				? { readonly kind: EventKey; } & { readonly value?: Events[EventKey]; }
				: [Events[EventKey]] extends [void] ? { readonly kind: EventKey; } & { readonly value?: void; }
				: { readonly kind: EventKey; } & { readonly value: Events[EventKey]; };
		}[keyof Events & string],
	): States => {
		if (!isRunning) { return currentState; }
		queue.push(event);
		return drain(send);
	};

	// If an EventBus is provided, subscribe to incoming events
	if (options?.bus) {
		busDisposer = EventBus.subscribe(options.bus).tap((msg) => {
			send(
				msg as unknown as ({
					[EventKey in keyof Events & string]: undefined extends Events[EventKey]
						? { readonly kind: EventKey; } & { readonly value?: Events[EventKey]; }
						: [Events[EventKey]] extends [void] ? { readonly kind: EventKey; } & { readonly value?: void; }
						: { readonly kind: EventKey; } & { readonly value: Events[EventKey]; };
				}[keyof Events & string]),
			);
		});
	}

	// Run initial state entry effect. A throwing initial entry or transition must not leave
	// a half-initialized actor or bus subscription behind.
	isProcessing = true;
	try {
		try {
			enterState(currentState, generation, send);
		} finally {
			isProcessing = false;
		}
		drain(send);
	} catch (error) {
		isRunning = false;
		queue.length = 0;
		try {
			exitState(currentState);
		} finally {
			if (busDisposer) {
				busDisposer();
				busDisposer = null;
			}
		}
		throw error;
	}

	return {
		...(actorId !== undefined ? { id: actorId } : {}),
		[Symbol.toStringTag]: actorId !== undefined ? `Machine.Actor(${actorId})` : "Machine.Actor",
		getState: () => currentState,
		send,
		subscribe: (listener: (state: States) => void) => {
			listeners.add(listener);
			return () => {
				listeners.delete(listener);
			};
		},
		abort: () => {
			if (!isRunning) {
				return;
			}
			isRunning = false;
			queue.length = 0;
			try {
				exitState(currentState);
			} finally {
				if (busDisposer) {
					busDisposer();
					busDisposer = null;
				}
			}
		},
		isRunning: () => isRunning,
	};
}

/**
 * Applies a fragment to a machine: per-state `on` handlers from the fragment are merged into
 * the machine's transition table (prior handlers on the same state are preserved), and the
 * result is returned as a machine widened by the fragment's states and events.
 *
 * Composition chains through `pipe`: each builder constrains the accumulated machine's events,
 * so omitting an earlier step fails at that pipe position.
 *
 * The fragment's `AllStates` targets must all exist in the accumulated machine: a fragment naming
 * a state the machine does not provide fails to compile at the composition site.
 *
 * @see {@link Machine.fragment} to type a fragment.
 * @example
 * ```ts
 * const withPayment = <States extends Machine.State<string>, Events extends { readonly RESET: void }>(
 *   machine: Machine<States, Events> & Machine.RequiresStates<Machine.State<"halted">>,
 * ): Machine<States | PayingState | FaultState, Events & PaymentEvents> =>
 *   Machine.merge(machine, paymentFragment);
 * ```
 */
function mergeMachine<
	States
		extends ([any] extends [void] ? { readonly kind: string; } & { readonly [_targetsBrand]?: (target: never) => void; }
			: { readonly kind: string; } & { readonly value: any; } & { readonly [_targetsBrand]?: (target: never) => void; }),
	LocalStates
		extends ([any] extends [void] ? { readonly kind: string; } & { readonly [_targetsBrand]?: (target: never) => void; }
			: { readonly kind: string; } & { readonly value: any; } & { readonly [_targetsBrand]?: (target: never) => void; }),
	Events extends Record<string, unknown>,
	FragmentEvents extends Record<string, unknown>,
	AllStates
		extends ([any] extends [void] ? { readonly kind: string; } & { readonly [_targetsBrand]?: (target: never) => void; }
			: { readonly kind: string; } & { readonly value: any; } & { readonly [_targetsBrand]?: (target: never) => void; }) =
			never,
>(
	machine: Machine<States, Events> & Machine.RequiresStates<AllStates>,
	fragment: Machine.Fragment<LocalStates, FragmentEvents, AllStates>,
): Machine<States | LocalStates, Events & FragmentEvents> {
	const table = machine.states as Record<
		string,
		{ readonly on?: Record<string, unknown>; readonly entry?: unknown; readonly exit?: unknown; }
	>;
	const fragmentTable = fragment as Record<
		string,
		{ readonly on?: Record<string, unknown>; readonly entry?: unknown; readonly exit?: unknown; }
	>;
	const merged: Record<string, unknown> = { ...table };
	for (const kind of Object.keys(fragmentTable)) {
		merged[kind] = { ...table[kind], ...fragmentTable[kind], on: { ...table[kind]?.on, ...fragmentTable[kind]?.on } };
	}
	return Machine.make<States | LocalStates, Events & FragmentEvents>(
		merged as unknown as Machine.TransitionTable<States | LocalStates, Events & FragmentEvents>,
	);
}

const fragmentMachine = <
	LocalStates
		extends ([any] extends [void] ? { readonly kind: string; } & { readonly [_targetsBrand]?: (target: never) => void; }
			: { readonly kind: string; } & { readonly value: any; } & { readonly [_targetsBrand]?: (target: never) => void; }),
	Events extends Record<string, unknown>,
	AllStates
		extends ([any] extends [void] ? { readonly kind: string; } & { readonly [_targetsBrand]?: (target: never) => void; }
			: { readonly kind: string; } & { readonly value: any; } & { readonly [_targetsBrand]?: (target: never) => void; }) =
			never,
>(fragment: Machine.Fragment<LocalStates, Events, AllStates>): Machine.Fragment<LocalStates, Events, AllStates> =>
	fragment;

/**
 * Builds a pipe-compatible machine block from a typed fragment. The returned builder consumes
 * the accumulated machine and returns it widened by the block's states and events.
 *
 * `Requires` is the contract for events: the accumulated machine's events must include every event
 * the fragment reacts to, so omitting an earlier step from the pipe fails to compile at that
 * position, naming the missing event. `AllStates` is the contract for states: every state the
 * fragment transitions back to must already exist in the accumulated machine, so composing onto a
 * base that does not provide it fails to compile at the composition site.
 *
 * @see {@link Machine.fragment} to type a fragment standalone.
 * @example
 * ```ts
 * const withPayment = Machine.block<
 *   PayingState | FaultState,
 *   PaymentEvents,
 *   { readonly RESET: void },
 *   Machine.State<"halted">
 * >({
 *   selecting: { on: { CARD_INSERTED: () => Machine.state("paying", { session: "t-1" }) } },
 *   paying: { on: { PAYMENT_APPROVED: () => Machine.state("paying", { session: "approved" }) } },
 *   fault: { on: { RESET: () => Machine.state("halted") } },
 * });
 *
 * const kiosk = pipe(baseMachine, withPayment, withCheckout);
 * ```
 */
function blockMachine<
	LocalStates
		extends ([any] extends [void] ? { readonly kind: string; } & { readonly [_targetsBrand]?: (target: never) => void; }
			: { readonly kind: string; } & { readonly value: any; } & { readonly [_targetsBrand]?: (target: never) => void; }),
	LocalEvents extends Record<string, unknown>,
	Requires extends Record<string, unknown> = Record<string, unknown>,
	AllStates
		extends ([any] extends [void] ? { readonly kind: string; } & { readonly [_targetsBrand]?: (target: never) => void; }
			: { readonly kind: string; } & { readonly value: any; } & { readonly [_targetsBrand]?: (target: never) => void; }) =
			never,
>(
	fragment: Machine.Fragment<LocalStates, LocalEvents & Requires, AllStates>,
): <
	States
		extends ([any] extends [void] ? { readonly kind: string; } & { readonly [_targetsBrand]?: (target: never) => void; }
			: { readonly kind: string; } & { readonly value: any; } & { readonly [_targetsBrand]?: (target: never) => void; }),
	Events extends Requires,
>(
	machine: Machine<States, Events> & Machine.RequiresStates<AllStates>,
) => Machine<States | LocalStates, Events & LocalEvents> {
	return <
		States
			extends ([any] extends [void] ? { readonly kind: string; } & { readonly [_targetsBrand]?: (target: never) => void; }
				: { readonly kind: string; } & { readonly value: any; } & { readonly [_targetsBrand]?: (target: never) => void; }),
		Events extends Requires,
	>(
		machine: Machine<States, Events> & Machine.RequiresStates<AllStates>,
	): Machine<States | LocalStates, Events & LocalEvents> => Machine.merge(machine, fragment);
}

export const Machine = {
	/**
	 * Creates a state machine definition from state configurations and event handlers.
	 *
	 * @example
	 * ```ts
	 * type AuthState =
	 *   | Machine.State<"loggedOut", void, "authenticating">
	 *   | Machine.State<"authenticating", { readonly email: string }, "authenticated" | "failed">
	 *   | Machine.State<"authenticated", { readonly token: string }, "loggedOut">
	 *   | Machine.State<"failed", { readonly error: string }, "authenticating" | "loggedOut">;
	 *
	 * type AuthEvents = {
	 *   SUBMIT: { readonly email: string };
	 *   RESOLVE: { readonly token: string };
	 *   REJECT: { readonly error: string };
	 *   LOGOUT: void;
	 * };
	 *
	 * const authMachine = Machine.make<AuthState, AuthEvents>({
	 *   loggedOut: {
	 *     on: {
	 *       SUBMIT: (_state, { email }) => Machine.state("authenticating", { email }),
	 *     },
	 *   },
	 *   authenticating: {
	 *     on: {
	 *       RESOLVE: (_state, { token }) => Machine.state("authenticated", { token }),
	 *       REJECT: (_state, { error }) => Machine.state("failed", { error }),
	 *     },
	 *   },
	 *   authenticated: {
	 *     on: {
	 *       LOGOUT: () => Machine.state("loggedOut"),
	 *     },
	 *   },
	 *   failed: {
	 *     on: {
	 *       SUBMIT: (_state, { email }) => Machine.state("authenticating", { email }),
	 *       LOGOUT: () => Machine.state("loggedOut"),
	 *     },
	 *   },
	 * });
	 * ```
	 */
	make: <
		States
			extends ([any] extends [void] ? { readonly kind: string; } & { readonly [_targetsBrand]?: (target: never) => void; }
				: { readonly kind: string; } & { readonly value: any; } & { readonly [_targetsBrand]?: (target: never) => void; }),
		Events extends Record<string, unknown>,
	>(states: Machine.TransitionTable<States, Events>): Machine<States, Events> => ({
		[Symbol.toStringTag]: "Machine",
		states: { ...states },
	}),

	/**
	 * Constructs a state variant without requiring manual type assertions.
	 *
	 * @example
	 * ```ts
	 * const idle = Machine.state("idle");
	 * const active = Machine.state("active", { count: 1 });
	 * ```
	 */
	state: makeState,

	/**
	 * Curried type guard that refines a state to a specific variant kind.
	 *
	 * @example
	 * ```ts
	 * if (Machine.is("authenticating")(state)) {
	 *   console.log(state.value.email);
	 * }
	 * ```
	 */
	is:
		<K extends string>(kind: K) =>
		<
			S
				extends ([any] extends [void] ? { readonly kind: string; } & { readonly [_targetsBrand]?: (target: never) => void; }
					: { readonly kind: string; } & { readonly value: any; } & { readonly [_targetsBrand]?: (target: never) => void; }),
		>(state: S): state is Extract<S, { readonly kind: K; }> => state.kind === kind,

	/**
	 * Exhaustive pattern matcher across all state variants of a machine.
	 *
	 * Both forms infer state payloads and the union of branch return values. The curried form
	 * takes its state type from the value it is piped with and requires a case for every state in
	 * that union while rejecting keys outside it. Called standalone, it accepts only the state
	 * kinds its cases handle; pass explicit `<States, R>` type arguments to pin or widen that
	 * union. A helper generic over the state union cannot infer through the cases type — annotate
	 * the state type there instead of relying on the piped value.
	 *
	 * Handlers run directly and an exception from a handler propagates out of `match`; an
	 * eliminator has no error channel. Catch errors inside a branch when you need to model them.
	 *
	 * @example
	 * ```ts
	 * const title = Machine.match(actor.getState(), {
	 *   loggedOut: () => "Please Sign In",
	 *   authenticating: ({ value }) => `Verifying ${value.email}...`,
	 *   authenticated: ({ value }) => `Logged in with token ${value.token}`,
	 *   failed: ({ value }) => `Error: ${value.error}`,
	 * });
	 * ```
	 */
	match: matchMachine,

	/**
	 * Pure, data-last transition function. Evaluates a transition on the provided state
	 * and returns the next state without executing lifecycle side effects.
	 *
	 * If the state does not handle the event, the current state is returned unchanged. A transition
	 * handler must not throw: an exception propagates to the caller and the state is unchanged.
	 * State kinds and event kinds must be declared machine members; external data must be validated
	 * before it enters a machine (garbage-in-garbage-out — a prototype-named kind through a contract
	 * violation is treated as an inherited property, not a member).
	 *
	 * @see {@link Machine.interpret} to run a stateful actor with async lifecycle effects.
	 *
	 * @example
	 * ```ts
	 * const outcome = pipe(
	 *   currentState,
	 *   Machine.transition(authMachine, { kind: "SUBMIT", value: { email: "dev@example.com" } }),
	 * );
	 * ```
	 */
	transition:
		<
			States
				extends ([any] extends [void] ? { readonly kind: string; } & { readonly [_targetsBrand]?: (target: never) => void; }
					: { readonly kind: string; } & { readonly value: any; } & { readonly [_targetsBrand]?: (target: never) => void; }),
			Events extends Record<string, unknown>,
		>(
			machine: Machine<States, Events>,
			event: {
				[EventKey in keyof Events & string]: undefined extends Events[EventKey]
					? { readonly kind: EventKey; } & { readonly value?: Events[EventKey]; }
					: [Events[EventKey]] extends [void] ? { readonly kind: EventKey; } & { readonly value?: void; }
					: { readonly kind: EventKey; } & { readonly value: Events[EventKey]; };
			}[keyof Events & string],
		) =>
		(state: States): States => {
			const config = machine.states[state.kind as States["kind"]];
			if (!config || !config.on) {
				return state;
			}
			const handler = config.on[event.kind as keyof Events & string];
			if (!handler) {
				return state;
			}
			return handler(state as any, (event as { readonly value?: unknown; }).value as any) as States;
		},

	/**
	 * Converters to standard external runtime structures.
	 */
	to: {
		/**
		 * Converts a state machine into an uncurried reducer function `(state, event) => nextState`
		 * directly compatible with React `useReducer`. A transition handler must not throw: an
		 * exception propagates to the caller and the state is unchanged.
		 *
		 * @see {@link Machine.transition} for pure, curried data-last pipeline transitions.
		 *
		 * @example
		 * ```ts
		 * // In React:
		 * const [state, dispatch] = useReducer(
		 *   Machine.to.reducer(checkoutMachine),
		 *   Machine.state("cart"),
		 * );
		 *
		 * ```
		 */
		reducer:
			<
				States
					extends ([any] extends [void]
						? { readonly kind: string; } & { readonly [_targetsBrand]?: (target: never) => void; }
						: { readonly kind: string; } & { readonly value: any; } & {
							readonly [_targetsBrand]?: (target: never) => void;
						}),
				Events extends Record<string, unknown>,
			>(machine: Machine<States, Events>) =>
			(
				state: States,
				event: {
					[EventKey in keyof Events & string]: undefined extends Events[EventKey]
						? { readonly kind: EventKey; } & { readonly value?: Events[EventKey]; }
						: [Events[EventKey]] extends [void] ? { readonly kind: EventKey; } & { readonly value?: void; }
						: { readonly kind: EventKey; } & { readonly value: Events[EventKey]; };
				}[keyof Events & string],
			): States => Machine.transition(machine, event)(state),
	},

	/**
	 * Starts an actor that stores state and runs its entry and exit effects.
	 *
	 * Manages active state lifecycles:
	 * - Runs `entry` effects on state entry, providing an `AbortSignal` and guarded `send`.
	 * - Automatically aborts active controllers and executes cleanup disposers when exiting a state.
	 * - Suppresses stale async dispatches from previously active states.
	 * - Queues re-entrant `send` calls to preserve sequential transition semantics.
	 * - Optionally synchronizes with an {@link EventBus}.
	 * - Callbacks must not throw. A throwing transition handler, listener, entry hook, cleanup
	 *   disposer, or exit hook stops the remaining callbacks for that event, leaves the actor
	 *   consistent, and propagates the exception to the caller of `send`, `interpret`, or `abort`.
	 *   A throwing initial entry stops the actor, clears its queue, runs its exit path, and disposes
	 *   its bus subscription before rethrowing. For a bus-delivered event there is no caller: the
	 *   exception escapes `EventBus.emit`.
	 *
	 * @see {@link Machine.transition} for pure stateless transitions.
	 *
	 * @example
	 * ```ts
	 * const actor = Machine.interpret(authMachine, { initial: Machine.state("loggedOut") });
	 * actor.subscribe((state) => console.log("Current state:", state.kind));
	 * actor.send({ kind: "SUBMIT", value: { email: "dev@example.com" } });
	 * ```
	 */
	interpret: interpretMachine,

	/**
	 * Typing helper for compositional machine fragments. Returns the fragment unchanged — the
	 * type parameters drive handler payload and transition-target checking at authoring time.
	 *
	 * Pass states provided by earlier blocks as the third type argument so a fragment handler
	 * may transition back to them. Naming a prior state there also types the `state` parameter of
	 * attach handlers on that state; without naming it, an attach handler may still return the
	 * state it is attached to (a self-loop) but its `state` parameter is `never`.
	 *
	 * @see {@link Machine.merge} to apply a fragment to a machine.
	 * @example
	 * ```ts
	 * const paymentFragment = Machine.fragment<
	 *   PayingState | FaultState,
	 *   PaymentEvents,
	 *   Machine.State<"halted">
	 * >({
	 *   paying: { on: { PAYMENT_APPROVED: () => Machine.state("paying", { session: "approved" }) } },
	 *   fault: { on: {} },
	 * });
	 * ```
	 */
	fragment: fragmentMachine,

	/** Implementation namespace for {@link Machine.merge} — see the function's JSDoc. */
	merge: mergeMachine,

	/**
	 * Builds a pipe-compatible machine block from a typed fragment. See the function's JSDoc.
	 *
	 * @see {@link Machine.fragment} for the fragment typing helper.
	 */
	block: blockMachine,
};

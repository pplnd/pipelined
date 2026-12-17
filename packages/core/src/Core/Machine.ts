import type { WithKind, WithValue } from "../internal/InternalTypes";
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
type MachineState<Kind extends string, Data = void, AllowedTargets extends string = string> = [Data] extends [void]
	? WithKind<Kind> & { readonly [_targetsBrand]?: (target: AllowedTargets) => void; }
	: WithKind<Kind> & WithValue<Data> & { readonly [_targetsBrand]?: (target: AllowedTargets) => void; };

type AnyMachineState = MachineState<string, any, never>;

type TargetsOf<S> = S extends { readonly [_targetsBrand]?: (target: infer T) => void; } ? T : string;

/**
 * A discriminated union of event messages accepted by a state machine.
 *
 * Conforms to `{ kind: Key, value: Events[Key] }` (where `void` or `undefined`
 * event payloads allow `value` to be omitted), ensuring direct compatibility
 * with {@link EventBus.Message}.
 */
type MachineEventMessage<Events extends Record<string, unknown>> = {
	[K in keyof Events & string]: undefined extends Events[K] ? WithKind<K> & { readonly value?: Events[K]; }
		: [Events[K]] extends [void] ? WithKind<K> & { readonly value?: void; }
		: WithKind<K> & WithValue<Events[K]>;
}[keyof Events & string];

/**
 * Transition handler function for a specific event within a state.
 *
 * The return type is constrained to either an allowed target state (as specified by
 * the state's `AllowedTargets` generic parameter) or the current state `S` (self-transition).
 */
type MachineTransitionHandler<S extends AnyMachineState, Payload, States extends AnyMachineState> = (
	state: S,
	payload: Payload,
) => Extract<States, { readonly kind: NonNullable<TargetsOf<S>>; }> | S;

/**
 * Context provided to state entry lifecycle effects.
 */
type MachineEntryContext<Events extends Record<string, unknown>> = {
	/**
	 * Sends an event to the actor while this entry is active.
	 * Calls after leaving the state or aborting the actor are ignored. While the actor is running,
	 * events already accepted remain queued and are processed in order.
	 */
	readonly send: (event: MachineEventMessage<Events>) => void;

	/**
	 * Scoped `AbortSignal` for the active state generation.
	 * Triggered when transitioning out of this state or when the actor is aborted.
	 */
	readonly signal: AbortSignal;
};

type MachineFragmentStateConfig<
	S extends AnyMachineState,
	LocalStates extends AnyMachineState,
	Events extends Record<string, unknown>,
	AllStates extends AnyMachineState,
> = {
	readonly on?: {
		readonly [E in keyof Events & string]?: MachineTransitionHandler<S, Events[E], LocalStates | AllStates>;
	};
	readonly entry?: (state: S, context: MachineEntryContext<Events>) => void | (() => void);
	readonly exit?: (state: S) => void;
};

type MachineFragmentAttachConfig<
	Events extends Record<string, unknown>,
	Attached extends AnyMachineState,
	Targets extends AnyMachineState,
> = {
	readonly on?: { readonly [E in keyof Events & string]?: (state: Attached, payload: Events[E]) => Targets; };
	// Lifecycle hooks a fragment may carry for its own states; never-typed params keep any
	// real hook assignable when the same key is checked against the owned-state config.
	readonly entry?: (state: never, context: never) => void | (() => void);
	readonly exit?: (state: never) => void;
};

/**
 * Configuration for a single state variant.
 */
type MachineStateConfig<
	S extends AnyMachineState,
	States extends AnyMachineState,
	Events extends Record<string, unknown>,
> = {
	/**
	 * Event transition handlers.
	 */
	readonly on?: { readonly [E in keyof Events & string]?: MachineTransitionHandler<S, Events[E], States>; };

	/**
	 * Lifecycle effect invoked when entering this state.
	 * May return a cleanup disposer function that executes when transitioning out of the state.
	 */
	readonly entry?: (state: S, context: MachineEntryContext<Events>) => void | (() => void);

	/**
	 * Lifecycle effect invoked when exiting this state.
	 */
	readonly exit?: (state: S) => void;
};

/**
 * Complete transition table mapping every state variant in `States` to its configuration.
 */
type MachineTransitionTable<States extends AnyMachineState, Events extends Record<string, unknown>> = {
	readonly [K in States["kind"]]: MachineStateConfig<Extract<States, { readonly kind: K; }>, States, Events>;
};

/**
 * Stateful execution actor returned by {@link Machine.interpret}.
 */
type MachineActor<States extends AnyMachineState, Events extends Record<string, unknown>> = {
	/**
	 * Diagnostic identifier for this running actor instance.
	 */
	readonly id?: string;
	readonly [Symbol.toStringTag]?: string;

	/**
	 * Returns the current active state of the machine.
	 */
	readonly getState: () => States;

	/**
	 * Sends an event to the actor and returns the resulting state.
	 * Re-entrant calls are queued and return the current state before the queued event is processed.
	 */
	readonly send: (event: MachineEventMessage<Events>) => States;

	/**
	 * Subscribes a listener to state changes.
	 * Returns an unsubscribe disposer function.
	 */
	readonly subscribe: (listener: (state: States) => void) => () => void;

	/**
	 * Halts the actor, aborts active state controllers, and runs exit cleanups.
	 */
	readonly abort: () => void;

	/**
	 * Returns whether the actor is currently running.
	 */
	readonly isRunning: () => boolean;
};

/**
 * Options for configuring {@link Machine.interpret}.
 */
type MachineInterpretOptions<
	States extends AnyMachineState,
	Events extends Record<string, unknown>,
	BusEvents extends Record<string, unknown> = Events,
> = {
	/** Initial state for this actor. */
	readonly initial: States;
	/**
	 * An optional diagnostic identifier for this running actor instance.
	 */
	readonly id?: string;

	/**
	 * An optional {@link EventBus} whose messages are forwarded to the actor. The bus must share at
	 * least one event kind with the machine, and shared event payloads must be compatible.
	 */
	readonly bus?: EventBus<BusEvents>;
};

type CompatibleBus<Events extends Record<string, unknown>, BusEvents extends Record<string, unknown>> =
	[keyof Events & keyof BusEvents & string] extends [never] ? never
		: {
			[K in keyof Events & keyof BusEvents & string]: [BusEvents[K]] extends [Events[K]] ? never : K;
		}[keyof Events & keyof BusEvents & string] extends never ? unknown
		: never;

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
export type Machine<States extends AnyMachineState, Events extends Record<string, unknown>> = {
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

function makeState<Kind extends string>(kind: Kind): MachineState<Kind, void, string>;
function makeState<Kind extends string, Data>(kind: Kind, value: Data): MachineState<Kind, Data, string>;
function makeState<Kind extends string, Data = void>(kind: Kind, value?: Data): MachineState<Kind, Data, string> {
	return (arguments.length > 1 ? { kind, value } : { kind }) as unknown as MachineState<Kind, Data, string>;
}

// =============================================================================
// Module Namespace and Const Literal
// =============================================================================

export namespace Machine {
	/** A machine state value: the declared `kind` plus that state's payload. */
	export type State<Kind extends string, Data = void, AllowedTargets extends string = string> = MachineState<
		Kind,
		Data,
		AllowedTargets
	>;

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
		LocalStates extends AnyMachineState,
		Events extends Record<string, unknown>,
		AllStates extends AnyMachineState = never,
	> =
		& {
			readonly [K in LocalStates["kind"]]?: MachineFragmentStateConfig<
				Extract<LocalStates, { readonly kind: K; }>,
				LocalStates,
				Events,
				AllStates
			>;
		}
		// Attach handlers on a prior state named in `AllStates` receive that state and its payload.
		& {
			readonly [K in Exclude<AllStates["kind"], LocalStates["kind"]>]?: MachineFragmentAttachConfig<
				Events,
				Extract<AllStates, { readonly kind: K; }>,
				LocalStates | AllStates
			>;
		}
		// Any other attached state keeps `state: never`, and may self-loop by returning its own kind.
		& { readonly [K in string]?: MachineFragmentAttachConfig<Events, never, LocalStates | AllStates | MachineState<K>>; };

	/**
	 * Machine-side precondition for composing a fragment whose handlers transition back to states an
	 * earlier block provided: every state in the fragment's `AllStates` must be a state the
	 * accumulated machine already provides. `Machine.merge` and `Machine.block` impose this on the
	 * fragment they receive; name it on the machine parameter when typing a generic builder that
	 * calls `Machine.merge` directly.
	 */
	export type RequiresStates<AllStates extends AnyMachineState> = {
		readonly [_statesBrand]?: (state: NoInfer<AllStates>) => void;
	};

	/** A machine event value, discriminated by its `kind` with the payload under `value`. */
	export type EventMessage<Events extends Record<string, unknown>> = MachineEventMessage<Events>;

	/** Computes the next state for one event in one state; returns the current state to stay put. */
	export type TransitionHandler<S extends AnyMachineState, Payload, States extends AnyMachineState> =
		MachineTransitionHandler<S, Payload, States>;

	/** Context given to entry effects: `send` for in-state events and a scoped `signal`. */
	export type EntryContext<Events extends Record<string, unknown>> = MachineEntryContext<Events>;

	/** Per-state configuration: transition handlers plus entry and exit effects. */
	export type StateConfig<
		S extends AnyMachineState,
		States extends AnyMachineState,
		Events extends Record<string, unknown>,
	> = MachineStateConfig<S, States, Events>;

	/** The states table of a machine definition, with one entry per state kind. */
	export type TransitionTable<States extends AnyMachineState, Events extends Record<string, unknown>> =
		MachineTransitionTable<States, Events>;

	/** A running machine instance: holds the current state, accepts events, and notifies subscribers. */
	export type Actor<States extends AnyMachineState, Events extends Record<string, unknown>> = MachineActor<
		States,
		Events
	>;

	/** Options for `Machine.interpret`: the initial state, an optional id, and an optional event bus. */
	export type InterpretOptions<
		States extends AnyMachineState = AnyMachineState,
		Events extends Record<string, unknown> = Record<string, unknown>,
	> = MachineInterpretOptions<States, Events>;
}

type MachineMatchCases<States extends AnyMachineState> = {
	readonly [K in States["kind"]]: (state: Extract<States, { readonly kind: K; }>) => unknown;
};
type MachineMatchExactCases<States extends AnyMachineState, Cases> = [States] extends [never] ? unknown
	: { readonly [K in Exclude<keyof Cases, States["kind"]>]: never; };
type MachineMatchMatcherState<States extends AnyMachineState, Cases> = [States] extends [never]
	? { readonly kind: keyof Cases & string; }
	: States;
type HandlerReturn<Handler> = Handler extends (state: any) => infer R ? R : never;
type MachineMatchResult<Cases> = { readonly [K in keyof Cases]: HandlerReturn<Cases[K]>; }[keyof Cases];

// A stored matcher has no piped state to infer from, so `States` defaults to `never` and the
// matcher accepts only the state kinds its own case keys cover. When contextual typing supplies
// the piped state union, keys outside that union are mapped to `never` so inline extra cases are
// rejected instead of silently contributing unreachable return types.
function matchMachine<
	States extends AnyMachineState = never,
	const Cases extends MachineMatchCases<States> = MachineMatchCases<States>,
>(
	cases: Cases & MachineMatchCases<States> & MachineMatchExactCases<States, Cases>,
): (state: MachineMatchMatcherState<States, Cases>) => MachineMatchResult<Cases>;
function matchMachine<States extends AnyMachineState, R>(
	cases: { readonly [K in States["kind"]]: (state: Extract<States, { readonly kind: K; }>) => R; },
): (state: States) => R;
function matchMachine<States extends AnyMachineState, const Cases extends MachineMatchCases<States>>(
	state: States,
	cases: Cases,
): MachineMatchResult<Cases>;
function matchMachine(
	arg1: AnyMachineState | Record<string, (state: any) => unknown>,
	arg2?: Record<string, (state: any) => unknown>,
) {
	if (arg2 === undefined) {
		const cases = arg1 as Record<string, (state: any) => unknown>;
		return (state: AnyMachineState) => cases[state.kind](state);
	}
	const state = arg1 as AnyMachineState;
	return arg2[state.kind](state);
}

function interpretMachine<States extends AnyMachineState, Events extends Record<string, unknown>>(
	machine: Machine<States, Events>,
	options: { readonly initial: States; readonly id?: string; readonly bus?: never; },
): MachineActor<States, Events>;

function interpretMachine<
	States extends AnyMachineState,
	Events extends Record<string, unknown>,
	BusEvents extends Record<string, unknown> = Events,
>(
	machine: Machine<States, Events>,
	options: MachineInterpretOptions<States, Events, BusEvents> & CompatibleBus<Events, BusEvents>,
): MachineActor<States, Events>;

function interpretMachine<
	States extends AnyMachineState,
	Events extends Record<string, unknown>,
	BusEvents extends Record<string, unknown> = Events,
>(
	machine: Machine<States, Events>,
	options: MachineInterpretOptions<States, Events, BusEvents>,
): MachineActor<States, Events> {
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
	const queue: MachineEventMessage<Events>[] = [];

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
		dispatch: (event: MachineEventMessage<Events>) => void,
	): void => {
		const controller = new AbortController();
		currentAbortController = controller;
		stateEntered = true;

		const config = machine.states[state.kind as States["kind"]];
		if (!config?.entry) {
			return;
		}

		const guardedSend = (event: MachineEventMessage<Events>): void => {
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

	const drain = (dispatch: (event: MachineEventMessage<Events>) => States): States => {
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
					exitState(prevState);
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

					if (isRunning) { enterState(nextState, currentGen, dispatch); }
				}
			}
		} finally {
			isProcessing = false;
		}

		return currentState;
	};
	const send = (event: MachineEventMessage<Events>): States => {
		if (!isRunning) { return currentState; }
		queue.push(event);
		return drain(send);
	};

	// If an EventBus is provided, subscribe to incoming events
	if (options?.bus) {
		busDisposer = EventBus.subscribe(options.bus).tap((msg) => {
			send(msg as unknown as MachineEventMessage<Events>);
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
		exitState(currentState);
		if (busDisposer) {
			busDisposer();
			busDisposer = null;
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
			exitState(currentState);
			if (busDisposer) {
				busDisposer();
				busDisposer = null;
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
	States extends AnyMachineState,
	LocalStates extends AnyMachineState,
	Events extends Record<string, unknown>,
	FragmentEvents extends Record<string, unknown>,
	AllStates extends AnyMachineState = never,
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
		merged as unknown as MachineTransitionTable<States | LocalStates, Events & FragmentEvents>,
	);
}

const fragmentMachine = <
	LocalStates extends AnyMachineState,
	Events extends Record<string, unknown>,
	AllStates extends AnyMachineState = never,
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
	LocalStates extends AnyMachineState,
	LocalEvents extends Record<string, unknown>,
	Requires extends Record<string, unknown> = Record<string, unknown>,
	AllStates extends AnyMachineState = never,
>(
	fragment: Machine.Fragment<LocalStates, LocalEvents & Requires, AllStates>,
): <States extends AnyMachineState, Events extends Requires>(
	machine: Machine<States, Events> & Machine.RequiresStates<AllStates>,
) => Machine<States | LocalStates, Events & LocalEvents> {
	return <States extends AnyMachineState, Events extends Requires>(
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
	make: <States extends AnyMachineState, Events extends Record<string, unknown>>(
		states: MachineTransitionTable<States, Events>,
	): Machine<States, Events> => ({ [Symbol.toStringTag]: "Machine", states: { ...states } }),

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
	is: <K extends string>(kind: K) => <S extends AnyMachineState>(state: S): state is Extract<S, { readonly kind: K; }> =>
		state.kind === kind,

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
	 * If the state does not handle the event, the current state is returned unchanged.
	 * State kinds and event kinds must be declared machine members; external data must be validated
	 * before it enters a machine (garbage-in-garbage-out — a prototype-named kind through a contract
	 * violation is treated as an inherited property, not a member).
	 *
	 * @see {@link Machine.interpret} to run a stateful actor with async lifecycle effects.
	 *
	 * @example
	 * ```ts
	 * const nextState = pipe(
	 *   currentState,
	 *   Machine.transition(authMachine, { kind: "SUBMIT", value: { email: "dev@example.com" } }),
	 * );
	 * ```
	 */
	transition:
		<States extends AnyMachineState, Events extends Record<string, unknown>>(
			machine: Machine<States, Events>,
			event: MachineEventMessage<Events>,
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
		 * directly compatible with React `useReducer`.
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
			<States extends AnyMachineState, Events extends Record<string, unknown>>(machine: Machine<States, Events>) =>
			(state: States, event: MachineEventMessage<Events>): States => Machine.transition(machine, event)(state),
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
	 * - Propagates synchronous callback errors at the callback that threw.
	 *
	 * @see {@link Machine.transition} for pure stateless transitions.
	 *
	 * @example
	 * ```ts
	 * const actor = Machine.interpret(authMachine, { initial: Machine.state("loggedOut") });
	 *
	 * const unsubscribe = actor.subscribe((state) => {
	 *   console.log("Current state:", state.kind);
	 * });
	 *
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

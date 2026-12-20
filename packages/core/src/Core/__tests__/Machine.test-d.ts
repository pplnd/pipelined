import { expectTypeOf, test } from "vitest";
import { pipe } from "../../Composition/pipe.ts";
import { EventBus } from "../EventBus.ts";
import { Machine } from "../Machine.ts";

// =============================================================================
// Test Domain Types
// =============================================================================

type AuthState =
	| Machine.State<"loggedOut", void, "authenticating">
	| Machine.State<"authenticating", { readonly email: string; }, "authenticated" | "failed">
	| Machine.State<"authenticated", { readonly token: string; }, "loggedOut">
	| Machine.State<"failed", { readonly error: string; }, "authenticating" | "loggedOut">;

declare const getAuthState: () => AuthState;

type AuthEvents = {
	SUBMIT: { readonly email: string; };
	RESOLVE: { readonly token: string; };
	REJECT: { readonly error: string; };
	LOGOUT: void;
};

// =============================================================================
// 1. State Construction & Contravariant Assignability
// =============================================================================

test("state: constructs states that assign cleanly to constrained unions with zero casts", () => {
	const loggedOut = Machine.state("loggedOut");
	const authenticating = Machine.state("authenticating", { email: "dev@example.com" });

	expectTypeOf(loggedOut).toEqualTypeOf<Machine.State<"loggedOut", void, string>>();
	expectTypeOf(authenticating).toEqualTypeOf<Machine.State<"authenticating", { email: string; }, string>>();

	// Positive bounds: assign directly to union variants without type assertions
	const _state1: AuthState = loggedOut;
	const _state2: AuthState = authenticating;

	expectTypeOf(_state1).toBeObject();
	expectTypeOf(_state2).toBeObject();

	// @ts-expect-error — cannot assign state with incorrect payload type
	const _badPayload: AuthState = Machine.state("authenticating", { email: 123 });

	expectTypeOf(_badPayload).toBeObject();

	// @ts-expect-error — cannot assign unknown state kind to domain union
	const _unknownKind: AuthState = Machine.state("nonexistent");

	expectTypeOf(_unknownKind).toBeObject();
});

// =============================================================================
// 2. Machine.make & Compile-Time Outbound Transition Constraints
// =============================================================================

test("make: validates transition table and enforces AllowedTargets at compile time", () => {
	const validMachine = Machine.make<AuthState, AuthEvents>({
		loggedOut: { on: { SUBMIT: (_state, { email }) => Machine.state("authenticating", { email }) } },
		authenticating: {
			on: {
				RESOLVE: (_state, { token }) => Machine.state("authenticated", { token }),
				REJECT: (_state, { error }) => Machine.state("failed", { error }),
			},
		},
		authenticated: { on: { LOGOUT: () => Machine.state("loggedOut") } },
		failed: {
			on: {
				SUBMIT: (_state, { email }) => Machine.state("authenticating", { email }),
				LOGOUT: () => Machine.state("loggedOut"),
			},
		},
	});

	expectTypeOf(validMachine).toEqualTypeOf<Machine<AuthState, AuthEvents>>();
	expectTypeOf(validMachine[Symbol.toStringTag]).toEqualTypeOf<string | undefined>();

	// @ts-expect-error — machine definitions do not have an ID
	expectTypeOf(validMachine.id).toBeString();

	Machine.make<AuthState, AuthEvents>({
		loggedOut: {
			on: {
				// @ts-expect-error — illegal outbound target: "loggedOut" cannot transition directly to "authenticated"
				SUBMIT: () => Machine.state("authenticated", { token: "bypass" }),
			},
		},
		authenticating: {},
		authenticated: {},
		failed: {},
	});

	// @ts-expect-error — missing state configuration: "failed" state omitted from states table
	Machine.make<AuthState, AuthEvents>({ loggedOut: {}, authenticating: {}, authenticated: {} });
});

// =============================================================================
// 3. Machine.is Type Guard Narrowing
// =============================================================================

test("is: refines state union down to the specific variant", () => {
	const state = getAuthState();

	if (Machine.is("authenticating")(state)) {
		expectTypeOf(state).toEqualTypeOf<
			Machine.State<"authenticating", { readonly email: string; }, "authenticated" | "failed">
		>();
		expectTypeOf(state.value.email).toEqualTypeOf<string>();
	} else {
		expectTypeOf(state).toEqualTypeOf<
			| Machine.State<"loggedOut", void, "authenticating">
			| Machine.State<"authenticated", { readonly token: string; }, "loggedOut">
			| Machine.State<"failed", { readonly error: string; }, "authenticating" | "loggedOut">
		>();
	}
});

// =============================================================================
// 4. Machine.match Exhaustive Pattern Matching
// =============================================================================

test("match: enforces exhaustive branch coverage and infers return type", () => {
	const state = getAuthState();

	const matcher = Machine.match<AuthState, string>({
		loggedOut: () => "logged-out",
		authenticating: (s) => s.value.email,
		authenticated: (s) => s.value.token,
		failed: (s) => s.value.error,
	});

	expectTypeOf(matcher(state)).toEqualTypeOf<string>();

	// @ts-expect-error — missing "failed" branch in match cases
	Machine.match<AuthState, string>({ loggedOut: () => "out", authenticating: () => "auth", authenticated: () => "ok" });
});

test("match: data-first form infers heterogeneous branch returns", () => {
	const state = getAuthState();
	const result = Machine.match(state, {
		loggedOut: () => null,
		authenticating: (s) => s.value.email,
		authenticated: (s) => s.value.token,
		failed: (s) => s.value.error,
	});

	expectTypeOf(result).toEqualTypeOf<string | null>();
});

test("match: curried form infers state payloads and branch returns in pipe", () => {
	const state = getAuthState();
	const piped = pipe(
		state,
		Machine.match({
			loggedOut: () => null,
			authenticating: (s) => s.value.email,
			authenticated: (s) => s.value.token,
			failed: (s) => s.value.error,
		}),
	);

	expectTypeOf(piped).toEqualTypeOf<string | null>();

	pipe(
		state,
		Machine.match({
			loggedOut: () => null,
			// @ts-expect-error — handler state payload must match the declared state
			authenticating: (s: { readonly kind: "authenticating"; readonly value: { readonly email: number; }; }) =>
				String(s.value.email),
			authenticated: (s) => s.value.token,
			failed: (s) => s.value.error,
		}),
	);

	pipe(
		state,
		// @ts-expect-error — every state kind needs a branch
		Machine.match({ loggedOut: () => null, authenticating: (s) => s.value.email, authenticated: (s) => s.value.token }),
	);

	pipe(
		state,
		Machine.match({
			loggedOut: () => null,
			authenticating: (s) => s.value.email,
			authenticated: (s) => s.value.token,
			failed: (s) => s.value.error,
			// @ts-expect-error — an extra case outside the piped state union is rejected
			extra: () => "extra",
		}),
	);
});

test("match: stored matcher accepts only the state kinds its cases handle", () => {
	const single = Machine.match({ idle: () => "idle" });

	expectTypeOf(single).toEqualTypeOf<(state: { readonly kind: "idle"; }) => string>();
	expectTypeOf(single(Machine.state("idle"))).toEqualTypeOf<string>();

	// @ts-expect-error — stored matcher with only an idle case rejects a missing kind
	single(Machine.state("missing"));

	const explicit = Machine.match<AuthState, string>({
		loggedOut: () => "logged-out",
		authenticating: (s) => s.value.email,
		authenticated: (s) => s.value.token,
		failed: (s) => s.value.error,
	});

	expectTypeOf(explicit).toEqualTypeOf<(state: AuthState) => string>();
	expectTypeOf(explicit(Machine.state("loggedOut"))).toEqualTypeOf<string>();

	// @ts-expect-error — explicit matcher rejects a state kind with no handler
	explicit(Machine.state("missing"));
});

// =============================================================================
// 5. Machine.transition & Actor.send Event Verification
// =============================================================================

test("transition & actor: validate event types and enforce strict payloads", () => {
	const machine = Machine.make<AuthState, AuthEvents>({
		loggedOut: {},
		authenticating: {},
		authenticated: {},
		failed: {},
	});

	const started = Machine.interpret(machine, { initial: Machine.state("loggedOut") });

	expectTypeOf(started).toEqualTypeOf<Machine.Actor<AuthState, AuthEvents>>();

	const actor = started;

	expectTypeOf(actor.id).toEqualTypeOf<string | undefined>();
	expectTypeOf(actor[Symbol.toStringTag]).toEqualTypeOf<string | undefined>();

	const actorWithOpts = Machine.interpret(machine, { initial: Machine.state("loggedOut"), id: "auth-actor" });

	expectTypeOf(actorWithOpts.id).toEqualTypeOf<string | undefined>();

	// @ts-expect-error — callback errors are handled by callbacks, not an actor option
	Machine.interpret(machine, { initial: Machine.state("loggedOut"), onError: () => {} });

	expectTypeOf(actor.getState()).toEqualTypeOf<AuthState>();
	expectTypeOf(actor.send({ kind: "LOGOUT" })).toEqualTypeOf<AuthState>();
	expectTypeOf(actor.send({ kind: "SUBMIT", value: { email: "dev@example.com" } })).toEqualTypeOf<AuthState>();
	expectTypeOf(actor.abort()).toEqualTypeOf<void>();

	// @ts-expect-error — unlisted event kind rejected
	actor.send({ kind: "UNKNOWN_EVENT" });

	// @ts-expect-error — invalid payload for SUBMIT (number instead of string)
	actor.send({ kind: "SUBMIT", value: { email: 123 } });

	expectTypeOf(Machine.transition(machine, { kind: "LOGOUT" })).toEqualTypeOf<(state: AuthState) => AuthState>();
	expectTypeOf(Machine.transition(machine, { kind: "LOGOUT" })(getAuthState())).toEqualTypeOf<AuthState>();

	// @ts-expect-error — unlisted event kind rejected in transition
	Machine.transition(machine, { kind: "UNKNOWN_EVENT" });
});

test("entry context: send returns void", () => {
	Machine.make<AuthState, AuthEvents>({
		loggedOut: {
			entry: (_state, context) => {
				expectTypeOf(context.send({ kind: "LOGOUT" })).toEqualTypeOf<void>();
				expectTypeOf(context.signal).toEqualTypeOf<AbortSignal>();

				// @ts-expect-error — invalid payload for SUBMIT
				context.send({ kind: "SUBMIT", value: { email: 123 } });
			},
		},
		authenticating: {},
		authenticated: {},
		failed: {},
	});

	expectTypeOf<Machine.EntryContext<AuthEvents>>().toEqualTypeOf<
		{ readonly send: (event: Machine.EventMessage<AuthEvents>) => void; readonly signal: AbortSignal; }
	>();
});

// =============================================================================
// 6. Synergy with EventBus
// =============================================================================

test("interpret: enforces EventBus schema compatibility", () => {
	const machine = Machine.make<AuthState, AuthEvents>({
		loggedOut: {},
		authenticating: {},
		authenticated: {},
		failed: {},
	});

	const compatibleBus = EventBus.make<AuthEvents>();
	const incompatibleBus = EventBus.make<{ OTHER: { count: number; }; }>();

	expectTypeOf(Machine.interpret(machine, { initial: Machine.state("loggedOut"), bus: compatibleBus })).toEqualTypeOf<
		Machine.Actor<AuthState, AuthEvents>
	>();

	// @ts-expect-error — incompatible event bus schema
	Machine.interpret(machine, { initial: Machine.state("loggedOut"), bus: incompatibleBus });

	// An options object held in a variable reaches the same compatibility check.
	const compatibleOptions = { initial: Machine.state("loggedOut"), bus: compatibleBus };

	expectTypeOf(Machine.interpret(machine, compatibleOptions)).toEqualTypeOf<Machine.Actor<AuthState, AuthEvents>>();

	const incompatibleOptions = { initial: Machine.state("loggedOut"), bus: incompatibleBus };

	// @ts-expect-error — incompatible event bus schema through a variable
	Machine.interpret(machine, incompatibleOptions);
});

// =============================================================================
// 7. Machine.to.reducer Type Verification
// =============================================================================

test("to.reducer: produces an uncurried reducer typed for React", () => {
	const machine = Machine.make<AuthState, AuthEvents>({
		loggedOut: {},
		authenticating: {},
		authenticated: {},
		failed: {},
	});

	const reducer = Machine.to.reducer(machine);

	expectTypeOf(reducer).toEqualTypeOf<(state: AuthState, event: Machine.EventMessage<AuthEvents>) => AuthState>();

	const next = reducer(getAuthState(), { kind: "LOGOUT" });

	expectTypeOf(next).toEqualTypeOf<AuthState>();

	// @ts-expect-error — unlisted event rejected in reducer
	reducer(getAuthState(), { kind: "UNKNOWN_ACTION" });

	// @ts-expect-error — invalid payload rejected in reducer
	reducer(undefined, { kind: "SUBMIT", value: { email: 123 } });
});

// =============================================================================
// 8. Regression Suite
// =============================================================================

test("interpret: accepts shared subset EventBus, superset EventBus, and Machine.InterpretOptions<States, Events>", () => {
	const machine = Machine.make<AuthState, AuthEvents>({
		loggedOut: {},
		authenticating: {},
		authenticated: {},
		failed: {},
	});

	const subsetBus = EventBus.make<{ LOGOUT: void; }>();
	const supersetBus = EventBus.make<AuthEvents & { PAGE_VIEW: { readonly url: string; }; }>();

	expectTypeOf(Machine.interpret(machine, { initial: Machine.state("loggedOut"), bus: subsetBus })).toEqualTypeOf<
		Machine.Actor<AuthState, AuthEvents>
	>();
	expectTypeOf(Machine.interpret(machine, { initial: Machine.state("loggedOut"), bus: supersetBus })).toEqualTypeOf<
		Machine.Actor<AuthState, AuthEvents>
	>();

	const incompatibleBus = EventBus.make<{ SUBMIT: { email: number; }; }>();
	const unrelatedBus = EventBus.make<{ OTHER: void; }>();

	// @ts-expect-error — shared events must have compatible payloads
	expectTypeOf(Machine.interpret(machine, { initial: Machine.state("loggedOut"), bus: incompatibleBus })).toBeObject();
	// @ts-expect-error — a bus must share an event with the machine
	expectTypeOf(Machine.interpret(machine, { initial: Machine.state("loggedOut"), bus: unrelatedBus })).toBeObject();

	const options: Machine.InterpretOptions<AuthState, AuthEvents> = {
		initial: Machine.state("loggedOut"),
		id: "auth-actor",
	};

	expectTypeOf(Machine.interpret(machine, { ...options, initial: Machine.state("loggedOut") })).toEqualTypeOf<
		Machine.Actor<AuthState, AuthEvents>
	>();

	type OptionalPayloadEvents = { RESET: { readonly reason?: string; } | undefined; };
	const optionalMsg: Machine.EventMessage<OptionalPayloadEvents> = { kind: "RESET" };

	expectTypeOf(optionalMsg).toMatchTypeOf<Machine.EventMessage<OptionalPayloadEvents>>();
});

test("message: Machine.EventMessage is assignable to EventBus.Message", () => {
	type MachineEvents = { readonly PING: void; readonly PONG: undefined; readonly SUBMIT: { readonly email: string; }; };

	const machine = Machine.make<Machine.State<"idle">, MachineEvents>({ idle: {} });
	const bus = EventBus.make<MachineEvents>();

	const ping: Machine.EventMessage<MachineEvents> = { kind: "PING" };
	const pong: Machine.EventMessage<MachineEvents> = { kind: "PONG" };
	const submit: Machine.EventMessage<MachineEvents> = { kind: "SUBMIT", value: { email: "dev@example.com" } };

	expectTypeOf<Machine.EventMessage<MachineEvents>>().toMatchTypeOf<EventBus.Message<MachineEvents>>();
	expectTypeOf(ping).toMatchTypeOf<EventBus.Message<MachineEvents>>();
	expectTypeOf(pong).toMatchTypeOf<EventBus.Message<MachineEvents>>();
	expectTypeOf(submit).toMatchTypeOf<EventBus.Message<MachineEvents>>();

	EventBus.emit(bus, ping);

	expectTypeOf(machine).toEqualTypeOf<Machine<Machine.State<"idle">, MachineEvents>>();
});

type PaymentState =
	| Machine.State<"paying", { readonly session: string; }>
	| Machine.State<"fault", { readonly fault: string; }>;
type PaymentEvents = {
	readonly CARD_INSERTED: void;
	readonly PAYMENT_APPROVED: { readonly session: string; };
	readonly TERMINAL_FAULT: { readonly fault: string; };
};
type CheckoutState = Machine.State<"checkout", { readonly authorized: boolean; }>;

const paymentBase = Machine.make<Machine.State<"selecting"> | Machine.State<"halted">, { readonly RESET: void; }>({
	selecting: { on: { RESET: () => Machine.state("halted") } },
	halted: { on: {} },
});

const withPayment = <States extends { readonly kind: string; }, Events extends { readonly RESET: void; }>(
	machine: Machine<States, Events> & Machine.RequiresStates<Machine.State<"halted">>,
): Machine<States | PaymentState, Events & PaymentEvents> =>
	Machine.merge(
		machine,
		Machine.fragment<PaymentState, PaymentEvents & { readonly RESET: void; }, Machine.State<"halted">>({
			selecting: { on: { CARD_INSERTED: () => Machine.state("paying", { session: "t-1" }) } },
			paying: { on: { PAYMENT_APPROVED: () => Machine.state("paying", { session: "approved" }) } },
			fault: { on: { RESET: () => Machine.state("halted") } },
		}),
	);

const withCheckout = <
	States extends { readonly kind: string; },
	Events extends { readonly PAYMENT_APPROVED: { readonly session: string; }; },
>(machine: Machine<States, Events>): Machine<States | CheckoutState, Events & { readonly CHECKOUT_DONE: void; }> =>
	Machine.merge(
		machine,
		Machine.fragment<CheckoutState, Events & { readonly CHECKOUT_DONE: void; }>({
			paying: { on: { CHECKOUT_DONE: () => Machine.state("checkout", { authorized: true }) } },
			checkout: { on: {} },
		}),
	);

test("blocks: the composed pipe typechecks and the send surface widens", () => {
	const composed = pipe(paymentBase, withPayment, withCheckout);
	const actor = Machine.interpret(composed, { initial: Machine.state("selecting") });
	const next = actor.send({ kind: "CARD_INSERTED", value: undefined });

	expectTypeOf(next.kind).toEqualTypeOf<"selecting" | "halted" | "paying" | "fault" | "checkout">();
});

test("blocks: the contract chain fails when a prior step is omitted", () => {
	expectTypeOf(pipe(paymentBase, withPayment, withCheckout)).not.toBeNever();

	// @ts-expect-error omitting withPayment breaks withCheckout's PAYMENT_APPROVED requirement
	pipe(paymentBase, withCheckout);
});

test("blocks: sending an event no step provides is rejected", () => {
	const composed = pipe(paymentBase, withPayment, withCheckout);
	const actor = Machine.interpret(composed, { initial: Machine.state("selecting") });
	const next = actor.send({ kind: "CARD_INSERTED", value: undefined });

	expectTypeOf(next.kind).toEqualTypeOf<"selecting" | "halted" | "paying" | "fault" | "checkout">();

	// @ts-expect-error an event no step provides is not in the send surface
	actor.send({ kind: "REFUND", value: undefined });
});

test("blocks: fragment handler payloads are typed from the declared events", () => {
	const fragment = Machine.fragment<
		Machine.State<"paying", { readonly session: string; }>,
		{ readonly PAYMENT_APPROVED: { readonly session: string; }; }
	>({
		paying: {
			on: {
				PAYMENT_APPROVED: (state, payload) => {
					expectTypeOf(payload.session).toEqualTypeOf<string>();
					expectTypeOf(state.kind).toEqualTypeOf<"paying">();

					return Machine.state("paying", { session: payload.session });
				},
			},
		},
	});

	expectTypeOf(fragment).toEqualTypeOf<
		Machine.Fragment<
			Machine.State<"paying", { readonly session: string; }>,
			{ readonly PAYMENT_APPROVED: { readonly session: string; }; }
		>
	>();
});

test("blocks: fragment payloads are checked against the declared events", () => {
	const fragment = Machine.fragment<
		Machine.State<"paying", { readonly session: string; }>,
		{ readonly PAYMENT_APPROVED: { readonly session: string; }; }
	>({
		paying: {
			on: {
				// @ts-expect-error the handler payload must match the declared event's payload type
				PAYMENT_APPROVED: (_state, payload: { readonly wrong: true; }) => {
					void payload;
					return Machine.state("paying", { session: "" });
				},
			},
		},
	});

	expectTypeOf(fragment).toEqualTypeOf<
		Machine.Fragment<
			Machine.State<"paying", { readonly session: string; }>,
			{ readonly PAYMENT_APPROVED: { readonly session: string; }; }
		>
	>();
});

test("blocks: fragment owned-state handlers check the returned state payload and kind", () => {
	type SessionEvents = { readonly APPROVE: { readonly session: string; }; };

	Machine.fragment<PaymentState, SessionEvents>({
		// @ts-expect-error the returned state must carry the declared payload type
		paying: { on: { APPROVE: () => Machine.state("paying", { session: 123 }) } },
		fault: { on: {} },
	});

	Machine.fragment<PaymentState, SessionEvents>({
		// @ts-expect-error undeclared state kind is rejected
		paying: { on: { APPROVE: () => Machine.state("bogus") } },
		fault: { on: {} },
	});

	const valid = Machine.fragment<PaymentState, SessionEvents>({
		paying: { on: { APPROVE: (_state, { session }) => Machine.state("paying", { session }) } },
		fault: { on: {} },
	});

	expectTypeOf(valid).toEqualTypeOf<Machine.Fragment<PaymentState, SessionEvents>>();
});

test("blocks: fragment and block handlers may return earlier-block states named in AllStates", () => {
	type SessionEvents = { readonly APPROVE: { readonly session: string; }; };
	type PriorState = Machine.State<"selecting"> | Machine.State<"halted">;

	const withPrior = Machine.fragment<PaymentState, SessionEvents, PriorState>({
		paying: { on: { APPROVE: () => Machine.state("halted") } },
		fault: { on: {} },
	});

	expectTypeOf(withPrior).toEqualTypeOf<Machine.Fragment<PaymentState, SessionEvents, PriorState>>();

	const block = Machine.block<PaymentState, SessionEvents, { readonly RESET: void; }, PriorState>({
		selecting: { on: { APPROVE: () => Machine.state("paying", { session: "t-1" }) } },
		paying: { on: { APPROVE: () => Machine.state("paying", { session: "t-1" }) } },
		fault: { on: { RESET: () => Machine.state("halted") } },
	});
	const composed = block(paymentBase);

	expectTypeOf(composed).toEqualTypeOf<
		Machine<
			Machine.State<"selecting"> | Machine.State<"halted"> | PaymentState,
			{ readonly RESET: void; } & SessionEvents
		>
	>();

	Machine.block<PaymentState, SessionEvents, { readonly RESET: void; }, PriorState>({
		selecting: { on: { APPROVE: () => Machine.state("paying", { session: "t-1" }) } },
		// @ts-expect-error a target outside the fragment's own and declared states is rejected
		paying: { on: { APPROVE: () => Machine.state("bogus") } },
		fault: { on: {} },
	});

	Machine.block<PaymentState, SessionEvents, { readonly RESET: void; }, PriorState>({
		selecting: { on: { APPROVE: () => Machine.state("paying", { session: "t-1" }) } },
		// @ts-expect-error a wrong payload is rejected in a block as well
		paying: { on: { APPROVE: () => Machine.state("paying", { session: 123 }) } },
		fault: { on: {} },
	});
});

test("blocks: a fragment naming a prior state the machine provides still composes", () => {
	type SessionEvents = { readonly APPROVE: { readonly session: string; }; };

	const fragment = Machine.fragment<PaymentState, SessionEvents, Machine.State<"halted">>({
		paying: { on: { APPROVE: () => Machine.state("halted") } },
		fault: { on: {} },
	});

	const composed = Machine.merge(paymentBase, fragment);
	const actor = Machine.interpret(composed, { initial: Machine.state("selecting") });
	const next = actor.send({ kind: "APPROVE", value: { session: "s-1" } });

	expectTypeOf(next.kind).toEqualTypeOf<"selecting" | "halted" | "paying" | "fault">();
});

test("blocks: a fragment naming a prior state the machine does not provide fails to compose", () => {
	const renamedBase = Machine.make<Machine.State<"selecting"> | Machine.State<"stopped">, { readonly RESET: void; }>({
		selecting: { on: { RESET: () => Machine.state("stopped") } },
		stopped: { on: {} },
	});
	type SessionEvents = { readonly APPROVE: { readonly session: string; }; };

	const haltedFragment = Machine.fragment<PaymentState, SessionEvents, Machine.State<"halted">>({
		paying: { on: { APPROVE: () => Machine.state("halted") } },
		fault: { on: {} },
	});

	// @ts-expect-error the base machine provides "stopped", not "halted", so the fragment cannot compose
	Machine.merge(renamedBase, haltedFragment);

	const haltedBlock = Machine.block<PaymentState, SessionEvents, { readonly RESET: void; }, Machine.State<"halted">>({
		paying: { on: { APPROVE: () => Machine.state("halted") } },
		fault: { on: { RESET: () => Machine.state("halted") } },
	});

	expectTypeOf(pipe(paymentBase, haltedBlock)).not.toBeNever();

	// @ts-expect-error the block returns "halted", which the base machine does not provide
	pipe(renamedBase, haltedBlock);
});

test("blocks: an attach handler may self-loop on a prior state without naming it in AllStates", () => {
	const fragment = Machine.fragment<PaymentState, { readonly CANCEL: void; }>({
		selecting: {
			on: {
				CANCEL: (state) => {
					expectTypeOf(state).toEqualTypeOf<never>();

					return Machine.state("selecting");
				},
			},
		},
		paying: {},
		fault: {},
	});

	expectTypeOf(fragment).toEqualTypeOf<Machine.Fragment<PaymentState, { readonly CANCEL: void; }>>();
});

test("blocks: an attach handler on a prior state listed in AllStates reads its payload and returns a new value", () => {
	type SelectingState = Machine.State<"selecting", { readonly step: number; }>;

	const fragment = Machine.fragment<PaymentState, { readonly TICK: void; }, SelectingState>({
		selecting: {
			on: {
				TICK: (state) => {
					expectTypeOf(state).toEqualTypeOf<SelectingState>();
					expectTypeOf(state.value.step).toEqualTypeOf<number>();

					return Machine.state("selecting", { step: state.value.step + 1 });
				},
			},
		},
		paying: {},
		fault: {},
	});

	expectTypeOf(fragment).toEqualTypeOf<Machine.Fragment<PaymentState, { readonly TICK: void; }, SelectingState>>();

	Machine.fragment<PaymentState, { readonly TICK: void; }, SelectingState>({
		// @ts-expect-error the prior state's payload type is checked on the returned value
		selecting: { on: { TICK: () => Machine.state("selecting", { step: "wrong" }) } },
		paying: {},
		fault: {},
	});
});

test("blocks: owned-state handler rules stay enforced alongside attach handlers", () => {
	Machine.fragment<PaymentState, { readonly CANCEL: void; }>({
		selecting: { on: { CANCEL: () => Machine.state("selecting") } },
		// @ts-expect-error an owned-state handler must return the declared payload type
		paying: { on: { CANCEL: () => Machine.state("paying", { session: 123 }) } },
		fault: {},
	});

	Machine.fragment<PaymentState, { readonly CANCEL: void; }>({
		selecting: { on: { CANCEL: () => Machine.state("selecting") } },
		// @ts-expect-error an owned-state handler cannot return an undeclared state kind
		paying: { on: { CANCEL: () => Machine.state("bogus") } },
		fault: {},
	});

	const valid = Machine.fragment<PaymentState, { readonly CANCEL: void; }>({
		selecting: { on: { CANCEL: () => Machine.state("selecting") } },
		paying: { on: { CANCEL: () => Machine.state("paying", { session: "s-1" }) } },
		fault: {},
	});

	expectTypeOf(valid).toEqualTypeOf<Machine.Fragment<PaymentState, { readonly CANCEL: void; }>>();
});

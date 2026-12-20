// Fixture for docs/src/content/docs/guides/use-machine.md.
// Fence-matched and compiled by `scripts/check-doc-fixtures.ts` — keep in sync with the guide.
import { Machine, Result } from "@pplnd/core";
import { useActor, useMachine } from "@pplnd/react";
import type { ReactNode } from "react";

type PaymentSession = { readonly id: string; };
type TerminalFault = { readonly code: string; readonly message: string; };
type KioskState =
	| Machine.State<"selecting", void, "paying">
	| Machine.State<"paying", void, "dispensing" | "fault">
	| Machine.State<"dispensing", { readonly session: PaymentSession; }, "idle">
	| Machine.State<"fault", { readonly fault: TerminalFault; }, "selecting">
	| Machine.State<"idle", void, never>;
type KioskEvents = {
	readonly CARD_INSERTED: void;
	readonly PAYMENT_APPROVED: { readonly session: PaymentSession; };
	readonly TERMINAL_FAULT: { readonly fault: TerminalFault; };
	readonly TRAY_EMPTY: void;
	readonly RESET: void;
};
declare const authorizeTerminal: (signal: AbortSignal) => Promise<Result<TerminalFault, PaymentSession>>;

declare function ItemGrid(): ReactNode;
declare function Terminal(props: { readonly busy?: boolean; }): ReactNode;
declare function Receipt(props: { readonly session: PaymentSession; }): ReactNode;
declare function AttendantNotice(props: { readonly fault: TerminalFault; }): ReactNode;
declare function SplashScreen(): ReactNode;

// --- block: kiosk checkout ---
// oxlint-disable no-unused-vars -- the guide fence destructures send alongside state
const kioskMachine = Machine.make<KioskState, KioskEvents>({
	selecting: { on: { CARD_INSERTED: () => Machine.state("paying") } },
	paying: {
		entry: (_state, { send, signal }) => {
			void authorizeTerminal(signal).then((r) =>
				Result.matchValue(r, {
					ok: (session) => send({ kind: "PAYMENT_APPROVED", value: { session } }),
					err: (fault) => send({ kind: "TERMINAL_FAULT", value: { fault } }),
				})
			);
		},
		on: {
			PAYMENT_APPROVED: (_state, { session }) => Machine.state("dispensing", { session }),
			TERMINAL_FAULT: (_state, { fault }) => Machine.state("fault", { fault }),
		},
	},
	dispensing: { on: { TRAY_EMPTY: () => Machine.state("idle") } },
	fault: { on: { RESET: () => Machine.state("selecting") } },
	idle: { on: {} },
});

export function KioskScreen() {
	const { state, send } = useMachine(kioskMachine, { initial: Machine.state("selecting") });

	return Machine.match(state, {
		selecting: () => <ItemGrid />,
		paying: () => <Terminal busy />,
		// payload guaranteed here
		dispensing: ({ value: { session } }) => <Receipt session={session} />,
		fault: ({ value: { fault } }) => <AttendantNotice fault={fault} />,
		idle: () => <SplashScreen />,
	});
}
// oxlint-enable no-unused-vars

// --- block: inputs bound to the actor ---
type FormState = Machine.State<"editing", { readonly value: string; }>;
type FormEvents = { readonly EMAIL_COMMITTED: string; };
declare const formActor: Machine.Actor<FormState, FormEvents>;
declare const selectEmail: (state: FormState) => string;

export function EmailField() {
	const { state: email, send } = useActor(formActor, selectEmail);
	return <input value={email} onChange={(e) => send({ kind: "EMAIL_COMMITTED", value: e.target.value })} />;
}

// Fixture for docs/src/content/docs/guides/use-resource.md.
// Fence-matched and compiled by `scripts/check-doc-fixtures.ts` — keep in sync with the guide.
import { RemoteData, Resource, Task } from "@pplnd/core";
import { useResource } from "@pplnd/react";
import type { ReactNode } from "react";

type PrinterSession = { readonly close: () => Promise<void>; };
type PairingFailure = { readonly kind: "Offline" | "Claimed"; readonly message: string; };
declare const deskId: string;
declare const pairPrinter: (deskId: string, signal?: AbortSignal) => Promise<PrinterSession>;
declare const toPairingError: (error: unknown) => PairingFailure;
declare function PairingError(props: { readonly error: PairingFailure; }): ReactNode;
declare function PairingSpinner(): ReactNode;
declare function LabelWorkflow(): ReactNode;

// --- block: pairing a label printer ---
// Release is an infallible Task: handle an expected close failure inside it
const releaseSession = (session: PrinterSession): Task<unknown> =>
	Task.tryCatch(() => session.close(), { onError: (error) => console.error(`Close failed: ${error}`) });

const printerSession = Resource.make(
	Task.Result.tryCatch((signal) => pairPrinter(deskId, signal), { onError: toPairingError }),
	releaseSession,
);

export function ReceptionTerminal() {
	const { state } = useResource(printerSession);

	return RemoteData.matchValue(state, {
		notAsked: () => null,
		loading: () => <PairingSpinner />,
		failure: (error) => <PairingError error={error} />,
		success: () => <LabelWorkflow />,
	});
}

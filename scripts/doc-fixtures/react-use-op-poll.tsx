// Fixture for docs/src/content/docs/guides/use-op-poll.md.
// Fence-matched and compiled by `scripts/check-doc-fixtures.ts` — keep in sync with the guide.
import { Duration, Op, Task } from "@pplnd/core";
import { useOp, useOpPoll } from "@pplnd/react";
import type { ReactNode } from "react";

type VehiclePosition = { readonly latitude: number; readonly longitude: number; };
declare const fetchPositions: (fleetId: string) => Task.Result<string, readonly VehiclePosition[]>;
declare function MapMarkers(props: { readonly positions: readonly VehiclePosition[]; }): ReactNode;
declare function Spinner(): ReactNode;

// --- block: fleet position refresh ---
const positionOp = Op.make((fleetId: string) => fetchPositions(fleetId));
const positionManager = Op.interpret(positionOp, { strategy: "restartable" });

export function FleetPanel({ fleetId }: { fleetId: string; }) {
	useOpPoll(positionManager, { every: Duration.seconds(15) }, fleetId);
	const { state } = useOp(positionManager);

	return Op.Outcome.is.ok(state) ? <MapMarkers positions={state.value} /> : <Spinner />;
}

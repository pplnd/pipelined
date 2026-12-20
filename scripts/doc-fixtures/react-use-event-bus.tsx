// Fixture for docs/src/content/docs/guides/use-event-bus.md.
// Fence-matched and compiled by `scripts/check-doc-fixtures.ts` — keep in sync with the guide.
import { EventBus } from "@pplnd/core";
import { useEventBus } from "@pplnd/react";
import { type ReactNode, useState } from "react";

type Row = { readonly id: string; readonly label: string; };

declare function ListRow(
	props: { readonly row: Row; readonly highlighted: boolean; readonly onFocus: () => void; },
): ReactNode;
declare function MapCanvas(): ReactNode;
declare function panTo(rowId: string): void;

// --- block: map and sidebar sync ---
type DashboardEvents = {
	readonly pinSelected: { readonly rowId: string; };
	readonly rowFocused: { readonly rowId: string; };
};

const dashboardBus = EventBus.make<DashboardEvents>();

export function SidebarList({ rows }: { rows: Row[]; }) {
	const [focusedId, setFocusedId] = useState<string | null>(null);
	useEventBus(dashboardBus, "pinSelected", ({ rowId }) => setFocusedId(rowId));

	return rows.map((row) => (
		<ListRow
			key={row.id}
			row={row}
			highlighted={row.id === focusedId}
			onFocus={() => EventBus.emit(dashboardBus, { kind: "rowFocused", value: { rowId: row.id } })}
		/>
	));
}

export function MapWidget() {
	useEventBus(dashboardBus, "rowFocused", ({ rowId }) => panTo(rowId));
	return <MapCanvas />;
}

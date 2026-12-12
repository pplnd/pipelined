import { Op, Task } from "@pplnd/core";
import { useOp } from "@pplnd/react";

// Created outside React, like any other state module. `useOp` only binds a component to it.
const customerSearch = Op.interpret(
	Op.make((query: string) =>
		Task.Result.tryCatch(async (signal) => {
			// Passing the signal is what lets `restartable` cancel the request it replaces.
			const response = await fetch(`/customers?query=${encodeURIComponent(query)}`, { signal });
			if (!response.ok) {
				throw new Error(`HTTP ${response.status}`);
			}
			return response.text();
		}, { onError: (error) => `Search request failed: ${String(error)}` })
	),
	{ strategy: "restartable" },
);

/**
 * Bind to the search field's `onChange`. A new query replaces the run in flight and aborts its request.
 */
export function searchCustomers(query: string): void {
	void customerSearch.run(query);
}

/**
 * Renders the manager's state. The logic stays in the manager; the component only reads it.
 */
export function CustomerSearchStatus(): string {
	const { state } = useOp(customerSearch);

	return Op.is.idle(state)
		? "Start typing to search"
		: Op.is.pending(state)
		? "Searching…"
		: Op.Outcome.is.ok(state)
		? state.value
		: Op.Outcome.is.err(state)
		? state.error
		: state.reason === "aborted"
		? "Search cancelled"
		: "Search interrupted";
}

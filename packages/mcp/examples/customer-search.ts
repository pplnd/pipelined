import { Op, Task } from "@pplnd/core";
import { useOp } from "@pplnd/react";

const customerSearch = Op.interpret(
	Op.make((query: string) =>
		Task.Result.tryCatch(async (signal) => {
			const response = await fetch(`/customers?query=${encodeURIComponent(query)}`, { signal });
			if (!response.ok) {
				throw new Error(response.statusText);
			}
			return response.text();
		}, { onError: (error) => ({ kind: "SearchFailed", message: String(error) }) })
	),
	{ strategy: "restartable" },
);

export function useCustomerSearch() {
	return useOp(customerSearch);
}

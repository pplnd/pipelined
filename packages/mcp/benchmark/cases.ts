export const configurations = ["unassisted", "docs-only", "skills-only", "mcp-only", "mcp-and-skills"] as const;

export const cases = {
	"config-validation": {
		task:
			"Parse a request timeout and an endpoint from untrusted configuration. Report both invalid fields and preserve valid zero values.",
		checks: ["reports-both-fields", "accepts-zero", "models-errors"],
	},
	"autocomplete": {
		task:
			"Implement autocomplete where the most recent request wins, stale work receives cancellation, and callers get a typed outcome.",
		checks: ["latest-wins", "transport-receives-abort", "all-callers-settle", "typed-error"],
	},
	"dependency-dag": {
		task:
			"Load account and product data in parallel, then compute a quote from both. A prerequisite failure prevents the quote from running.",
		checks: ["independent-steps-overlap", "dependency-order", "failure-skips-dependent"],
	},
	"ttl-cache": {
		task: "Cache prices by SKU for a specified TTL. Concurrent lookups of the same SKU should share the load.",
		checks: ["redundant-loads-coalesce", "fresh-value-reused", "expired-value-reloaded"],
	},
	"resource-cleanup": {
		task:
			"Lease a connection to read an order. Close it after either success or a typed failure, and skip the query if leasing fails.",
		checks: ["releases-on-success", "releases-on-failure", "acquisition-short-circuits"],
	},
	"order-lifecycle": {
		task: "Model an order moving from draft to paid to shipped, with cancellation available only before shipping.",
		checks: ["allowed-transitions", "rejects-forbidden-transition", "payload-matches-state"],
	},
} as const;

export type BenchmarkCase = keyof typeof cases;

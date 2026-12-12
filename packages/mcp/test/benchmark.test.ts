import assert from "node:assert/strict";
import { test } from "vitest";
import { cases, configurations } from "../benchmark/cases.ts";
import { report } from "../benchmark/report.ts";

test("report: separates compile passes, behavioral passes, and measured costs", () => {
	const base = {
		case: "autocomplete",
		trial: 1,
		inventedApis: [],
		libraryMisuses: [],
		checks: Object.fromEntries(cases.autocomplete.checks.map((name) => [name, true])),
	};
	const results = report({
		model: "example",
		runs: configurations.map((configuration) => ({
			...base,
			configuration,
			compiled: configuration !== "unassisted",
			...(configuration === "mcp-only" ? { tokens: 100, elapsedMs: 2000 } : {}),
		})),
	});
	assert.equal(results.completeMatrix, false);
	assert.equal(results.results.find((row) => row.configuration === "unassisted")?.behaviorPasses, 0);
	assert.equal(results.results.find((row) => row.configuration === "mcp-only")?.meanTokens, 100);
	assert.equal(results.results.find((row) => row.configuration === "docs-only")?.meanTokens, undefined);
	assert.throws(() =>
		report({ model: "example", runs: [{ ...base, configuration: "mcp-only", compiled: true, checks: {} }] })
	);
});

test("report: refuses duplicate runs and an incomplete case matrix", () => {
	const run = {
		case: "autocomplete",
		trial: 1,
		inventedApis: [],
		libraryMisuses: [],
		checks: Object.fromEntries(cases.autocomplete.checks.map((name) => [name, true])),
		compiled: true,
	};
	assert.throws(
		() =>
			report({
				model: "example",
				runs: [...configurations.map((configuration) => ({ ...run, configuration })), {
					...run,
					configuration: "unassisted",
				}],
			}),
		/Duplicate benchmark run/u,
	);
	assert.equal(
		report({ model: "example", runs: configurations.map((configuration) => ({ ...run, configuration, trial: 2 })) })
			.completeMatrix,
		false,
	);
});

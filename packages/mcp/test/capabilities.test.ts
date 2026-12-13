import assert from "node:assert/strict";
import { test } from "vitest";
import { capabilities, recommend } from "../src/capabilities.ts";
import { createCatalog } from "../src/catalog.ts";
import { mergedRecommendations } from "../src/server.ts";

function symbolsAreAsync(result: ReturnType<typeof recommend>): boolean {
	const swapped = result.recommendations.find(({ requirement }) => requirement === "typed-errors");
	return swapped === undefined || swapped.symbols[0] === "Task.Result";
}

test("recommend: swaps typed-errors for typed-async when the work is asynchronous", () => {
	const plain = recommend(["typed-errors"], "@pplnd/core");
	assert.deepEqual(plain.recommendations.map(({ symbols }) => symbols), [["Result", "Result.tryCatch", "Result.chain"]]);
	const async = recommend(["typed-errors", "typed-async"], "@pplnd/core");
	assert.ok(async.recommendations.every(({ requirement }) => requirement !== "typed-errors" || symbolsAreAsync(async)));
});

test("recommend: asks the decision questions of every selected sibling group", () => {
	const { decisions, recommendations } = recommend([
		"typed-events",
		"forward-selected-events",
		"state-transitions",
		"pure-transitions",
	], "@pplnd/core");
	assert.deepEqual(
		[...decisions].sort(),
		[
			"Do local listeners need this message, or should a selected subset cross into another domain bus?",
			"Should entering and leaving a state start and stop work, or should dispatch only compute the next state?",
			"Who decides whether this event is valid in the current state?",
		].sort(),
	);
	const events = recommendations.find(({ requirement }) => requirement === "typed-events");
	assert.equal(events?.guide, "recipes/events-and-state");
	assert.deepEqual(events?.symbols, ["EventBus.emit", "Machine.interpret"]);
});

test("recommend: marks requirements of selected groups conditional and others unconditional", () => {
	const { recommendations } = recommend(["starts-per-window", "concurrent-jobs", "typed-async"], "@pplnd/core");
	const conditionals = Object.fromEntries(
		recommendations.map(({ requirement, conditional }) => [requirement, conditional]),
	);
	assert.equal(conditionals["starts-per-window"], true);
	assert.equal(conditionals["concurrent-jobs"], true);
	assert.equal(conditionals["typed-async"], false);
});

test("recommend: reports requirements that belong to another package", () => {
	const { otherPackages, recommendations } = recommend(["request-progress", "component-load"], "@pplnd/core");
	assert.deepEqual(recommendations.map(({ requirement }) => requirement), ["request-progress"]);
	assert.deepEqual(otherPackages, [{ requirement: "component-load", package: "@pplnd/react" }]);
	const react = recommend(["request-progress", "component-load"], "@pplnd/react");
	assert.deepEqual(react.recommendations.map(({ requirement }) => requirement), ["component-load"]);
	assert.deepEqual(react.otherPackages, [{ requirement: "request-progress", package: "@pplnd/core" }]);
});

test("recommend: overrides the events recommendation when the machine is event driven", () => {
	const { recommendations } = recommend(["typed-events", "state-transitions"], "@pplnd/core");
	const events = recommendations.find(({ requirement }) => requirement === "typed-events");
	assert.match(events?.advice ?? "", /actor’s current state/u);
});

test("recommend: keeps the raw capability table aligned with the recommendation shape", () => {
	for (const [requirement, capability] of Object.entries(capabilities)) {
		assert.ok(capability.symbols.length > 0, requirement);
		assert.match(capability.guide, /^guides\/|^recipes\//u);
	}
});

test("mergedRecommendations: merges packages, dedupes decisions, and drops pointers when all were consulted", () => {
	const catalog = (name: string) =>
		createCatalog({
			package: name === "@pplnd/core" ? "@pplnd/core" : "@pplnd/react",
			version: "1.0.0",
			api: [
				{
					symbol: "Result",
					importName: "Result",
					declarations: [],
					signatures: [],
					documentation: "",
					members: [],
					source: { path: "src/index.ts", line: 1 },
				},
				{
					symbol: "useOp",
					importName: "useOp",
					declarations: [],
					signatures: [],
					documentation: "",
					members: [],
					source: { path: "src/index.ts", line: 1 },
				},
			],
			guides: [
				{
					id: "guides/result",
					title: "Result",
					description: "",
					markdown: "",
					sections: [],
					source: { path: "docs/guides/result.md" },
				},
				{
					id: "guides/use-op",
					title: "useOp",
					description: "",
					markdown: "",
					sections: [],
					source: { path: "docs/guides/use-op.md" },
				},
			],
			examples: [],
		});
	const core = catalog("@pplnd/core");
	const react = catalog("@pplnd/react");
	const both = mergedRecommendations(["request-progress", "component-load"], [core, react], undefined);
	assert.deepEqual(both.recommendations.map(({ requirement, package: pkg }) => [requirement, pkg]), [
		["request-progress", "@pplnd/core"],
		["component-load", "@pplnd/react"],
	]);
	assert.deepEqual(both.otherPackages, []);

	const foreign = mergedRecommendations(["request-progress"], [react], "@pplnd/react");
	assert.deepEqual(foreign.otherPackages, [{ requirement: "request-progress", package: "@pplnd/core" }]);
	assert.deepEqual(foreign.recommendations, []);

	const sibling = mergedRecommendations(["cancel-stale-requests", "debounce"], [core], "@pplnd/core");
	assert.ok(sibling.decisions.length > 0);
});

import assert from "node:assert/strict";
import { test } from "vitest";
import { createCatalog } from "../src/catalog.ts";
import type { PackageSnapshot } from "../src/snapshot.ts";

const guideMarkdown = "## Core Behavior\nbody\n## Example\nexample body";

const snapshot: PackageSnapshot = {
	package: "@pplnd/core",
	version: "1.0.0",
	api: [
		{
			symbol: "Task.Result.tryCatch",
			importName: "Task",
			declarations: [],
			signatures: ["tryCatch<A, E>(start: (signal: AbortSignal) => Deferred<E, A>, options): Task.Result<E, A>"],
			documentation: "Wraps a lazy asynchronous operation that can fail.".repeat(20),
			members: [],
			source: { path: "src/Core/Task.ts", line: 12 },
		},
		{
			symbol: "pipe",
			importName: "pipe",
			declarations: [],
			signatures: [],
			documentation: "Compose functions.",
			members: [],
			source: { path: "src/index.ts", line: 1 },
		},
	],
	guides: [{
		id: "guides/op",
		title: "Op",
		description: "Restartable request managers.",
		markdown: guideMarkdown,
		sections: [
			{ id: "core-behavior", title: "Core Behavior", start: 0, end: guideMarkdown.indexOf("## Example") },
			{ id: "example", title: "Example", start: guideMarkdown.indexOf("## Example"), end: guideMarkdown.length },
		],
		source: { path: "docs/guides/op.md" },
	}],
	examples: [{
		id: "examples/request-lifecycle",
		title: "Request lifecycle",
		description: "Load one request with a typed failure.",
		code: "Task.Result.tryCatch(fetch)",
		symbols: ["Task.Result.tryCatch"],
		guideId: "recipes/request-lifecycle",
		source: { path: "scripts/doc-fixtures/request-lifecycle.ts" },
	}],
};

test("search: ranks an exact id above word and keyword matches", () => {
	const catalog = createCatalog(snapshot);
	const results = catalog.search("task.result.tryCatch");
	const [exact] = results;
	assert.ok(exact);
	assert.deepEqual(
		{ rank: exact.rank, kind: exact.kind, id: exact.id, package: exact.package },
		{ rank: 3, kind: "api", id: "Task.Result.tryCatch", package: "@pplnd/core" },
	);
	// The checked example references the symbol, so it keyword-matches below the exact hit.
	assert.ok(results.every(({ rank }) => rank === 1 || rank === 3));
	const word = catalog.search("op guides");
	assert.deepEqual(word.map(({ rank, id }) => [rank, id]), [[2, "guides/op"]]);
	const keyword = catalog.search("restartable managers");
	assert.deepEqual(keyword.map(({ rank, id }) => [rank, id]), [[1, "guides/op"]]);
	assert.deepEqual(catalog.search("absent entirely"), []);
});

test("search: collapses description whitespace and truncates to 240 characters", () => {
	const catalog = createCatalog(snapshot);
	const [entry] = catalog.search("wraps a lazy");
	assert.ok(entry);
	assert.ok(entry.description.length <= 240);
	assert.doesNotMatch(entry.description, /\s\s/u);
});

test("getApi: returns the entry with its import specifier and example backreferences", () => {
	const catalog = createCatalog(snapshot);
	const api = catalog.getApi("Task.Result.tryCatch");
	assert.equal(api?.importSpecifier, "@pplnd/core");
	assert.deepEqual(api?.exampleIds, ["examples/request-lifecycle"]);
	assert.equal(catalog.getApi("Task._internal"), undefined);
});

test("getGuide: serves the whole guide, one section, and reports a missing section", () => {
	const catalog = createCatalog(snapshot);
	const whole = catalog.getGuide("guides/op");
	assert.match(whole?.markdown ?? "", /^## Core Behavior/u);
	assert.deepEqual(whole?.sections.map(({ id }) => id), ["core-behavior", "example"]);
	const section = catalog.getGuide("guides/op", "example");
	assert.equal(section?.markdown, "## Example\nexample body");
	assert.equal(catalog.getGuide("guides/op", "unknown-heading")?.markdown, undefined);
	assert.equal(catalog.getGuide("guides/absent"), undefined);
});

test("getExample: returns checked examples by id", () => {
	const catalog = createCatalog(snapshot);
	assert.equal(catalog.getExample("examples/request-lifecycle")?.symbols.join(" "), "Task.Result.tryCatch");
	assert.equal(catalog.getExample("examples/absent"), undefined);
});

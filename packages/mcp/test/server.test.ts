import { Client } from "@modelcontextprotocol/client";
import { InMemoryTransport } from "@modelcontextprotocol/server";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "vitest";
import * as z from "zod/v4";
import { createServerFactory } from "../src/server.ts";
import { corePackage, type Snapshot } from "../src/snapshot.ts";
import { resolveWorkspace, type Workspace } from "../src/workspace.ts";

const snapshot: Snapshot = JSON.parse(
	readFileSync(fileURLToPath(new URL("../dist/snapshot.json", import.meta.url)), "utf8"),
);
const coreVersion = snapshot.packages.find((entry) => entry.package === corePackage)?.version;
const workspace = resolveWorkspace(fileURLToPath(new URL("../", import.meta.url)));

const loose = z.looseObject({ package: z.string(), version: z.string() });
const errorShape = z.looseObject({
	package: z.string(),
	version: z.string(),
	error: z.looseObject({
		code: z.string(),
		message: z.string(),
		availableIn: z.string().optional(),
		availableVersions: z.array(z.string()).optional(),
	}),
	sections: z.array(z.unknown()).optional(),
});

async function connect(
	t: { readonly onTestFinished: (hook: () => Promise<void> | void) => void; },
	mode: Parameters<typeof createServerFactory>[2],
	source: Snapshot = snapshot,
) {
	const server = createServerFactory(source, "test", mode)();
	const client = new Client({ name: "server-test", version: "1" });
	const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
	await Promise.all([client.connect(clientTransport), server.server.connect(serverTransport)]);
	t.onTestFinished(() => client.close());
	return client;
}

test("server: serves the five public tools with package-tagged search across catalogs", async ({ onTestFinished }) => {
	const client = await connect({ onTestFinished }, { kind: "http" });
	const discovery = await client.listTools();
	assert.deepEqual(discovery.tools.map(({ name }) => name).sort(), [
		"analyze_usage",
		"get_api",
		"get_examples",
		"get_guide",
		"migration",
		"recommend",
		"search",
	]);

	const searched = z.looseObject({
		package: z.string(),
		version: z.string(),
		results: z.array(z.looseObject({ kind: z.string(), id: z.string(), package: z.string() })),
	}).parse((await client.callTool({ name: "search", arguments: { query: "useOp", limit: 1 } })).structuredContent);
	assert.deepEqual(searched.results.map(({ kind, id, package: pkg }) => [kind, id, pkg]), [[
		"api",
		"useOp",
		"@pplnd/react",
	]]);
});

test("server: crosses the package boundary for symbols, guides, and examples", async ({ onTestFinished }) => {
	const client = await connect({ onTestFinished }, { kind: "http" });
	const api = loose.parse(
		(await client.callTool({ name: "get_api", arguments: { symbol: "useOp" } })).structuredContent,
	);
	assert.equal(api.package, "@pplnd/react");

	const hinted = await client.callTool({ name: "get_api", arguments: { symbol: "useOp", package: "@pplnd/core" } });
	assert.equal(hinted.isError, true);
	assert.equal(errorShape.parse(hinted.structuredContent).error.availableIn, "@pplnd/react");

	const guide = loose.parse(
		(await client.callTool({ name: "get_guide", arguments: { id: "guides/use-op" } })).structuredContent,
	);
	assert.equal(guide.package, "@pplnd/react");
	const guideHint = await client.callTool({
		name: "get_guide",
		arguments: { id: "guides/use-op", package: "@pplnd/core" },
	});
	assert.equal(guideHint.isError, true);
	assert.equal(errorShape.parse(guideHint.structuredContent).error.availableIn, "@pplnd/react");
	const section = await client.callTool({ name: "get_guide", arguments: { id: "guides/use-op", section: "unknown" } });
	assert.equal(section.isError, true);
	assert.ok(Array.isArray(errorShape.parse(section.structuredContent).sections));

	const example = loose.parse(
		(await client.callTool({ name: "get_examples", arguments: { id: "examples/customer-search" } })).structuredContent,
	);
	assert.equal(example.package, "@pplnd/react");
	const exampleHint = await client.callTool({
		name: "get_examples",
		arguments: { id: "examples/customer-search", package: "@pplnd/core" },
	});
	assert.equal(exampleHint.isError, true);
	const exampleMiss = await client.callTool({ name: "get_examples", arguments: { id: "examples/absent" } });
	assert.equal(exampleMiss.isError, true);
	const missedExample = errorShape.safeParse(exampleMiss.structuredContent);
	assert.ok(missedExample.success && missedExample.data.error.availableIn === undefined);
});

test("server: flags an implicit version drift and refuses an explicit absent version", async ({ onTestFinished }) => {
	// Drift is real, not a faked map value: the catalog tools resolve the installation at call
	// time, so the workspace declares a different release than the bundle describes.
	const root = mkdtempSync(join(tmpdir(), "pplnd-mcp-drift-"));
	mkdirSync(join(root, "node_modules", "@pplnd", "core"), { recursive: true });
	writeFileSync(
		join(root, "node_modules", "@pplnd", "core", "package.json"),
		JSON.stringify({ name: "@pplnd/core", version: "0.0.1" }),
	);
	onTestFinished(() => rmSync(root, { force: true, recursive: true }));
	const drifted: Workspace = { ...workspace, root };
	const client = await connect({ onTestFinished }, { kind: "stdio", workspace: drifted });
	const implicit = loose.parse(
		(await client.callTool({ name: "get_api", arguments: { symbol: "Result" } })).structuredContent,
	);
	assert.equal(implicit.installedVersion, "0.0.1");
	assert.equal(implicit.versionMismatch, true);
	const explicit = loose.parse(
		(await client.callTool({ name: "get_api", arguments: { symbol: "Result", version: coreVersion } })).structuredContent,
	);
	assert.equal(explicit.versionMismatch, undefined);
	const refused = await client.callTool({ name: "get_api", arguments: { symbol: "Result", version: "0.0.2" } });
	assert.equal(refused.isError, true);
	const { error } = errorShape.parse(refused.structuredContent);
	assert.equal(error.code, "version_unavailable");
	assert.deepEqual(error.availableVersions, [coreVersion]);
});

test("server: recommends across both packages when none is named", async ({ onTestFinished }) => {
	const client = await connect({ onTestFinished }, { kind: "http" });
	const data = z.looseObject({
		package: z.string(),
		version: z.string(),
		recommendations: z.array(z.looseObject({ requirement: z.string(), package: z.string() })),
		otherPackages: z.array(z.unknown()),
	}).parse(
		(await client.callTool({ name: "recommend", arguments: { requirements: ["request-progress", "component-load"] } }))
			.structuredContent,
	);
	assert.deepEqual(data.recommendations.map(({ requirement, package: pkg }) => [requirement, pkg]), [
		["request-progress", "@pplnd/core"],
		["component-load", "@pplnd/react"],
	]);
	assert.deepEqual(data.otherPackages, []);

	const react = z.looseObject({
		package: z.string(),
		version: z.string(),
		recommendations: z.array(z.looseObject({ exampleIds: z.array(z.string()) })),
	}).parse(
		(await client.callTool({
			name: "recommend",
			arguments: { package: "@pplnd/react", requirements: ["react-op-state"] },
		})).structuredContent,
	);
	assert.deepEqual(react.recommendations[0]?.exampleIds, ["examples/customer-search"]);
});

test("server: local tools require a workspace and an installed package", async ({ onTestFinished }) => {
	const client = await connect({ onTestFinished }, { kind: "stdio" });
	const required = await client.callTool({ name: "check_snippet", arguments: { code: "export const value = 1;" } });
	assert.equal(required.isError, true);
	assert.equal(errorShape.parse(required.structuredContent).error.code, "workspace_required");

	const bare: Workspace = { ...workspace, installed: new Map() };
	const bareClient = await connect({ onTestFinished }, { kind: "stdio", workspace: bare });
	const missing = await bareClient.callTool({
		name: "check_snippet",
		arguments: { code: "export const value = 1;", package: "@pplnd/react" },
	});
	assert.equal(missing.isError, true);
	assert.equal(errorShape.parse(missing.structuredContent).error.code, "package_not_installed");

	const drifted: Workspace = {
		...workspace,
		installed: new Map(
			[...workspace.installed].map(([name, installation]) => [name, { ...installation, version: "0.0.1" }]),
		),
	};
	const driftedClient = await connect({ onTestFinished }, { kind: "stdio", workspace: drifted });
	const refused = await driftedClient.callTool({
		name: "check_snippet",
		arguments: { code: "export const value = 1;", version: "9.9.9" },
	});
	assert.equal(refused.isError, true);
	const refusal = errorShape.parse(refused.structuredContent);
	assert.equal(refusal.error.code, "version_unavailable");
	assert.deepEqual(refusal.error.availableVersions, ["0.0.1"]);

	// An implicit check over a drifted workspace flags the drift like the lookup tools do.
	const flagged = z.looseObject({ version: z.string(), catalogVersion: z.string(), versionMismatch: z.boolean() }).parse(
		(await driftedClient.callTool({ name: "check_snippet", arguments: { code: "export const value = 1;" } }))
			.structuredContent,
	);
	assert.equal(flagged.version, "0.0.1");
	assert.equal(flagged.versionMismatch, true);
});

test("server: type-checks a snippet and answers the analysis tools over the local transport", async ({ onTestFinished }) => {
	const client = await connect({ onTestFinished }, { kind: "stdio", workspace });
	const checked = z.looseObject({ package: z.string(), version: z.string(), ok: z.boolean() }).parse(
		(await client.callTool({
			name: "check_snippet",
			arguments: { code: 'import { Result } from "@pplnd/core"; export const label = Result.make.ok("ready");' },
		})).structuredContent,
	);
	assert.equal(checked.ok, true);

	// An explicit version that matches the installation is accepted and reports no drift.
	const matched = z.looseObject({
		version: z.string(),
		catalogVersion: z.string(),
		versionMismatch: z.boolean().optional(),
	}).parse(
		(await client.callTool({
			name: "check_snippet",
			arguments: { code: "export const value = 1;", version: checked.version },
		})).structuredContent,
	);
	assert.equal(matched.versionMismatch, undefined);
	assert.equal(matched.catalogVersion, matched.version);

	const analyzed = z.looseObject({ findings: z.array(z.looseObject({ code: z.string() })) }).parse(
		(await client.callTool({
			name: "analyze_usage",
			arguments: { code: 'import { Result } from "@pplnd/core"; Result.map((v: number) => Result.make.ok(v));' },
		})).structuredContent,
	);
	assert.deepEqual(analyzed.findings.map(({ code }) => code), ["PPLND005"]);

	const migrated = z.looseObject({ migrations: z.array(z.unknown()) }).parse(
		(await client.callTool({ name: "migration", arguments: { code: 'input ?? "default"' } })).structuredContent,
	);
	assert.equal(migrated.migrations.length, 1);
});

test("server: reports two concurrent compiler checks as busy", async ({ onTestFinished }) => {
	const client = await connect({ onTestFinished }, { kind: "stdio", workspace });
	const call = () =>
		client.callTool({
			name: "check_snippet",
			arguments: { code: 'import { Result } from "@pplnd/core"; export const value = Result.make.ok(1);' },
		});
	const third = await Promise.all([call(), call(), call()]);
	const busy = third.map((result) => errorShape.safeParse(result.structuredContent)).filter((outcome) =>
		outcome.success && outcome.data.error.code === "compiler_busy"
	);
	assert.equal(busy.length, 1);
});

test("server: refuses a snapshot without the requested package catalog", async ({ onTestFinished }) => {
	const coreOnly: Snapshot = { packages: snapshot.packages.filter((entry) => entry.package === corePackage) };
	const client = await connect({ onTestFinished }, { kind: "http" }, coreOnly);
	const missing = await client.callTool({ name: "get_api", arguments: { symbol: "Result", package: "@pplnd/react" } });
	assert.equal(missing.isError, true);
	const content = missing.content.find((item) => item.type === "text");
	assert.ok(content);
	assert.match(content.text, /Missing generated catalog/u);
});

test("server: asks sibling decisions, points at the other package, and reports plain misses", async ({ onTestFinished }) => {
	const client = await connect({ onTestFinished }, { kind: "http" });
	const sibling = z.looseObject({
		decisions: z.array(z.string()),
		otherPackages: z.array(z.looseObject({ requirement: z.string(), package: z.string() })),
	}).parse(
		(await client.callTool({ name: "recommend", arguments: { requirements: ["cancel-stale-requests", "debounce"] } }))
			.structuredContent,
	);
	assert.ok(sibling.decisions.length > 0);

	const react = z.looseObject({
		otherPackages: z.array(z.looseObject({ requirement: z.string(), package: z.string() })),
	}).parse(
		(await client.callTool({
			name: "recommend",
			arguments: { package: "@pplnd/react", requirements: ["request-progress"] },
		})).structuredContent,
	);
	assert.deepEqual(react.otherPackages, [{ requirement: "request-progress", package: "@pplnd/core" }]);

	const api = await client.callTool({ name: "get_api", arguments: { symbol: "nope" } });
	assert.equal(api.isError, true);
	const missed = errorShape.safeParse(api.structuredContent);
	assert.ok(missed.success && missed.data.error.availableIn === undefined);
	const guide = await client.callTool({ name: "get_guide", arguments: { id: "guides/absent" } });
	assert.equal(guide.isError, true);
});

test("server: a partial snapshot returns a structured miss instead of throwing", async ({ onTestFinished }) => {
	const coreOnly: Snapshot = { packages: snapshot.packages.filter((entry) => entry.package === corePackage) };
	const client = await connect({ onTestFinished }, { kind: "http" }, coreOnly);
	const missed = await client.callTool({ name: "get_api", arguments: { symbol: "nope", package: "@pplnd/core" } });
	assert.equal(missed.isError, true);
	const parsed = errorShape.parse(missed.structuredContent);
	assert.equal(parsed.error.code, "symbol_not_found");
});

test("server: a version filter hides a sibling package whose bundle version differs", async ({ onTestFinished }) => {
	const mismatched: Snapshot = {
		packages: snapshot.packages.map((entry) => ({
			...entry,
			version: entry.package === corePackage ? "1.0.0" : "2.0.0",
		})),
	};
	const client = await connect({ onTestFinished }, { kind: "http" }, mismatched);
	const hinted = await client.callTool({
		name: "get_api",
		arguments: { symbol: "useOp", package: "@pplnd/core", version: "1.0.0" },
	});

	assert.equal(hinted.isError, true);
	const parsed = errorShape.parse(hinted.structuredContent);

	assert.equal(parsed.error.code, "symbol_not_found");
	assert.equal(parsed.error.availableIn, undefined);
	const sibling = await client.callTool({ name: "get_api", arguments: { symbol: "useOp", package: "@pplnd/core" } });

	assert.equal(errorShape.parse(sibling.structuredContent).error.availableIn, "@pplnd/react");

	const searched = z.looseObject({
		package: z.string(),
		version: z.string(),
		results: z.array(z.looseObject({ id: z.string(), package: z.string() })),
	}).parse(
		(await client.callTool({ name: "search", arguments: { query: "useOp", limit: 1, version: "2.0.0" } }))
			.structuredContent,
	);
	assert.equal(searched.package, "@pplnd/react");
	assert.equal(searched.version, "2.0.0");
});

test("server: implicit lookup consults only the available catalogs of a partial snapshot", async ({ onTestFinished }) => {
	const coreOnly: Snapshot = { packages: snapshot.packages.filter((entry) => entry.package === corePackage) };
	const client = await connect({ onTestFinished }, { kind: "http" }, coreOnly);
	const searched = z.looseObject({
		package: z.string(),
		version: z.string(),
		results: z.array(z.looseObject({ id: z.string(), package: z.string() })),
	}).parse((await client.callTool({ name: "search", arguments: { query: "Result", limit: 1 } })).structuredContent);
	assert.equal(searched.package, "@pplnd/core");
	assert.equal(searched.results[0]?.package, "@pplnd/core");

	const api = loose.parse(
		(await client.callTool({ name: "get_api", arguments: { symbol: "Result" } })).structuredContent,
	);
	assert.equal(api.package, "@pplnd/core");
});

test("server: reports the snapshot build time in catalog and snippet replies", async ({ onTestFinished }) => {
	const builtAt = "2026-01-02T03:04:05.000Z";
	const stamped: Snapshot = { ...snapshot, snapshotBuiltAt: builtAt };
	const client = await connect({ onTestFinished }, { kind: "stdio", workspace }, stamped);
	const api = z.looseObject({ snapshotBuiltAt: z.string() }).parse(
		(await client.callTool({ name: "get_api", arguments: { symbol: "Result" } })).structuredContent,
	);
	assert.equal(api.snapshotBuiltAt, builtAt);
	const checked = z.looseObject({ snapshotBuiltAt: z.string() }).parse(
		(await client.callTool({ name: "check_snippet", arguments: { code: "export const value = 1;" } })).structuredContent,
	);
	assert.equal(checked.snapshotBuiltAt, builtAt);
});

test("server: omits the snapshot build time when it is absent or unparsable", async ({ onTestFinished }) => {
	const { snapshotBuiltAt: _removed, ...unstamped } = snapshot;
	const plainClient = await connect({ onTestFinished }, { kind: "http" }, unstamped);
	const plainApi = z.looseObject({ package: z.string(), version: z.string() }).parse(
		(await plainClient.callTool({ name: "get_api", arguments: { symbol: "Result" } })).structuredContent,
	);
	assert.equal("snapshotBuiltAt" in plainApi, false);

	const invalid: Snapshot = { ...snapshot, snapshotBuiltAt: "not-a-timestamp" };
	const invalidClient = await connect({ onTestFinished }, { kind: "http" }, invalid);
	const invalidApi = z.looseObject({ package: z.string(), version: z.string() }).parse(
		(await invalidClient.callTool({ name: "get_api", arguments: { symbol: "Result" } })).structuredContent,
	);
	assert.equal("snapshotBuiltAt" in invalidApi, false);

	const bare: Workspace = { ...workspace, installed: new Map() };
	const localClient = await connect({ onTestFinished }, { kind: "stdio", workspace: bare }, unstamped);
	const missing = z.looseObject({ package: z.string(), version: z.string() }).parse(
		(await localClient.callTool({ name: "check_snippet", arguments: { code: "export const value = 1;" } }))
			.structuredContent,
	);
	assert.equal("snapshotBuiltAt" in missing, false);
});

test("server: reports a release that lands while the server is running", async ({ onTestFinished }) => {
	const root = mkdtempSync(join(tmpdir(), "pplnd-mcp-upgrade-"));
	mkdirSync(join(root, "node_modules", "@pplnd", "core"), { recursive: true });
	const manifest = join(root, "node_modules", "@pplnd", "core", "package.json");
	writeFileSync(manifest, JSON.stringify({ name: "@pplnd/core", version: coreVersion ?? "0.0.0" }));
	onTestFinished(() => rmSync(root, { force: true, recursive: true }));

	const client = await connect({ onTestFinished }, { kind: "stdio", workspace: { ...workspace, root } });
	const before = loose.parse(
		(await client.callTool({ name: "get_api", arguments: { symbol: "Result" } })).structuredContent,
	);
	assert.equal(before.installedVersion, coreVersion);
	assert.equal(before.versionMismatch, undefined);

	// The workspace is upgraded under the running server. A startup-only resolution would keep
	// reporting the release it saw when it started.
	writeFileSync(manifest, JSON.stringify({ name: "@pplnd/core", version: "9.9.9" }));
	const after = loose.parse(
		(await client.callTool({ name: "get_api", arguments: { symbol: "Result" } })).structuredContent,
	);
	assert.equal(after.installedVersion, "9.9.9");
	assert.equal(after.versionMismatch, true);
});

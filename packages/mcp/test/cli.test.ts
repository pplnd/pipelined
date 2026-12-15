import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { test } from "vitest";
import * as z from "zod/v4";

const installedBin = process.env.PPLND_MCP_TEST_BIN;
const command = installedBin ?? process.execPath;
const args = installedBin ? [] : [fileURLToPath(new URL("../dist/cli.js", import.meta.url))];
const core: { readonly version: string; } = JSON.parse(
	readFileSync(new URL("../../core/package.json", import.meta.url), "utf8"),
);
const publicTools = ["get_api", "get_examples", "get_guide", "recommend", "search"];
const analysisTools = ["analyze_usage", "migration"];
const tools = [...publicTools, ...analysisTools, "check_snippet"].sort();
const workspace = fileURLToPath(new URL("../", import.meta.url));
const response = z.looseObject({ package: z.literal("@pplnd/core"), version: z.string() });

function payload(result: Awaited<ReturnType<Client["callTool"]>>) {
	const text = result.content.find((item) => item.type === "text");
	assert.ok(text);
	const data = response.parse(result.structuredContent);
	assert.deepEqual(JSON.parse(text.text), result.structuredContent);
	assert.equal(data.version, core.version);
	return data;
}

test("stdio: ships dist as a self-contained bundle", () => {
	const bundle = readFileSync(new URL("../dist/cli.js", import.meta.url), "utf8");
	assert.doesNotMatch(bundle, /(?:from|import) "(?:@modelcontextprotocol|@babel|zod)[/."]/u);
	assert.doesNotMatch(bundle, /(?:from|import) "\.\.\/package\.json"/u);
});

test.for(["legacy", "modern"])(
	"stdio: discovers and calls the four tools over %s",
	{ timeout: 10_000 },
	async (era, { onTestFinished }) => {
		const client = new Client(
			{ name: "pipelined-mcp-test", version: "1.0.0" },
			{ versionNegotiation: era === "legacy" ? { mode: "legacy" } : { mode: { pin: "2026-07-28" } } },
		);
		const transport = new StdioClientTransport({ command, args, cwd: tmpdir() });
		onTestFinished(() => client.close());
		await client.connect(transport);
		assert.equal(client.getProtocolEra(), era);
		assert.equal(client.getServerVersion()?.name, "@pplnd/mcp");
		const discovery = await client.listTools();
		assert.deepEqual(discovery.tools.map(({ name }) => name).sort(), tools);
		assert.ok(discovery.tools.every(({ annotations }) => annotations?.readOnlyHint));

		const search = payload(await client.callTool({ name: "search", arguments: { query: "PIPE", limit: 1 } }));
		assert.ok(Array.isArray(search.results));
		assert.equal(search.results.length, 1);
		assert.equal(search.results[0].kind, "api");
		assert.equal(search.results[0].id, "pipe");

		const api = payload(
			await client.callTool({ name: "get_api", arguments: { symbol: "Task.Result.tryCatch", version: core.version } }),
		);
		assert.ok(api.api && typeof api.api === "object");
		assert.ok("importSpecifier" in api.api && api.api.importSpecifier === "@pplnd/core");
		assert.ok("importName" in api.api && api.api.importName === "Task");
		assert.ok("signatures" in api.api && Array.isArray(api.api.signatures));
		assert.match(api.api.signatures[0], /onError: \(error: unknown\) => E;.*Task\.Result<E, Awaited<A>>/u);
		assert.ok("documentation" in api.api && typeof api.api.documentation === "string" && api.api.documentation.length);
		assert.ok("exampleIds" in api.api && Array.isArray(api.api.exampleIds));
		assert.ok(api.api.exampleIds.includes("examples/request-lifecycle"));

		const guide = payload(
			await client.callTool({ name: "get_guide", arguments: { id: "guides/op", section: "core-behavior" } }),
		);
		assert.ok(guide.guide && typeof guide.guide === "object" && "markdown" in guide.guide);
		assert.ok(typeof guide.guide.markdown === "string");
		assert.match(guide.guide.markdown, /^## Core Behavior\n/u);
		assert.doesNotMatch(guide.guide.markdown, /^## Example/mu);
		const choosing = payload(await client.callTool({ name: "get_guide", arguments: { id: "basics/choosing" } }));
		assert.ok(choosing.guide);

		const examples = payload(
			await client.callTool({ name: "get_examples", arguments: { id: "examples/request-lifecycle" } }),
		);
		assert.ok(Array.isArray(examples.examples));
		assert.equal(examples.examples.length, 1);
		assert.equal(examples.examples[0].guideId, "recipes/request-lifecycle");
		assert.match(examples.examples[0].code, /from "@pplnd\/core"/u);

		const unavailable = await client.callTool({ name: "get_api", arguments: { symbol: "pipe", version: "0.0.0" } });
		assert.equal(unavailable.isError, true);
		assert.deepEqual(payload(unavailable).error, {
			code: "version_unavailable",
			message: "The requested package version is absent from this bundle.",
			requestedVersion: "0.0.0",
			availableVersions: [core.version],
		});

		const missing = await client.callTool({ name: "get_api", arguments: { symbol: "Task._TaskResult" } });
		assert.equal(missing.isError, true);
		assert.ok(payload(missing).error);
		const missingSection = await client.callTool({
			name: "get_guide",
			arguments: { id: "guides/op", section: "unknown-heading" },
		});
		assert.equal(missingSection.isError, true);
		assert.ok(Array.isArray(payload(missingSection).sections));

		const invalid = await client.callTool({ name: "search", arguments: { query: " ", limit: 31 } });
		assert.equal(invalid.isError, true);

		const pipe = payload(await client.callTool({ name: "get_api", arguments: { symbol: "pipe" } }));
		assert.ok(pipe.api && typeof pipe.api === "object" && "signatures" in pipe.api);
		assert.ok(Array.isArray(pipe.api.signatures));
		assert.equal(pipe.api.signatures.length, 11);
	},
);

test(
	"stdio: writes only JSON-RPC to stdout and exits when stdin closes",
	{ timeout: 5_000 },
	async ({ onTestFinished }) => {
		const server = spawn(command, args, { cwd: tmpdir(), stdio: ["pipe", "pipe", "pipe"] });
		onTestFinished(() => {
			server.kill();
		});
		const stdout = createInterface({ input: server.stdout });
		const messages: unknown[] = [];
		const firstLine = once(stdout, "line");
		const closed = once(server, "close");
		let stderr = "";
		server.stderr.setEncoding("utf8").on("data", (chunk: string) => {
			stderr += chunk;
		});
		stdout.on("line", (line) => {
			messages.push(JSON.parse(line));
		});
		server.stdin.write(
			`${
				JSON.stringify({
					jsonrpc: "2.0",
					id: 1,
					method: "initialize",
					params: { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "stdio-test", version: "1.0.0" } },
				})
			}\n`,
		);
		await firstLine;
		server.stdin.end();
		assert.deepEqual(await closed, [0, null], stderr);
		assert.equal(stderr, "");
		assert.equal(messages.length, 1);
		assert.ok(
			messages[0] && typeof messages[0] === "object" && "result" in messages[0]
				&& "id" in messages[0] && messages[0].id === 1,
		);
	},
);

test("recommend: checks combined requirements and includes versioned React evidence", async ({ onTestFinished }) => {
	const client = new Client({ name: "recommend-test", version: "1.0.0" });
	onTestFinished(() => client.close());
	await client.connect(new StdioClientTransport({ command, args, cwd: tmpdir() }));
	const selected = payload(
		await client.callTool({
			name: "recommend",
			arguments: { requirements: ["cancel-stale-requests", "debounce", "typed-errors"] },
		}),
	);
	assert.ok(Array.isArray(selected.decisions) && selected.decisions.length === 1);
	assert.ok(Array.isArray(selected.recommendations) && selected.recommendations.length === 3);
	assert.ok(selected.recommendations.find((entry) => entry.requirement === "debounce")?.conditional);
	assert.ok(
		selected.recommendations.find((entry) => entry.requirement === "typed-errors")?.symbols.includes("Task.Result"),
	);
	assert.ok(selected.recommendations.every((entry) => entry.source.url.startsWith("https://pplnd.dev/")));

	const react = await client.callTool({
		name: "recommend",
		arguments: { package: "@pplnd/react", requirements: ["react-op-state"] },
	});
	const data = z.looseObject({ package: z.literal("@pplnd/react"), version: z.string() }).parse(react.structuredContent);
	assert.ok(Array.isArray(data.recommendations));
	assert.deepEqual(data.recommendations[0].exampleIds, ["examples/customer-search"]);
});

test(
	"check_snippet: reports compiler diagnostics and inferred exports",
	{ timeout: 25_000 },
	async ({ onTestFinished }) => {
		const client = new Client({ name: "compiler-test", version: "1.0.0" });
		onTestFinished(() => client.close());
		await client.connect(new StdioClientTransport({ command, args: [...args, "--workspace", workspace], cwd: tmpdir() }));
		const checked = payload(
			await client.callTool({
				name: "check_snippet",
				arguments: {
					code: 'import { Result } from "@pplnd/core"; export const label = Result.make.ok("ready");',
					inferExports: true,
				},
			}),
		);
		assert.equal(checked.ok, true);
		assert.equal(checked.context, "package-only");
		assert.ok(typeof checked.inferredExports === "string");
		assert.match(checked.inferredExports, /declare const label: .*Result\.Ok<string>/u);

		const invalid = payload(
			await client.callTool({
				name: "check_snippet",
				arguments: { code: 'import { Result } from "@pplnd/core"; Result.ok("ready");' },
			}),
		);
		assert.equal(invalid.ok, false);
		assert.ok(Array.isArray(invalid.diagnostics));
		assert.equal(invalid.diagnostics[0].code, "TS2339");
	},
);

test("lookup: flags a drifting installed version and still refuses an explicit absent version", async ({ onTestFinished }) => {
	const fixture = mkdtempSync(join(tmpdir(), "pplnd-mcp-version-"));
	const packageDirectory = join(fixture, "node_modules", "@pplnd", "core");
	mkdirSync(packageDirectory, { recursive: true });
	writeFileSync(join(packageDirectory, "package.json"), '{"name":"@pplnd/core","version":"0.0.1","main":"index.cjs"}');
	writeFileSync(join(packageDirectory, "index.cjs"), "");
	const client = new Client({ name: "version-test", version: "1.0.0" });
	onTestFinished(async () => {
		await client.close();
		rmSync(fixture, { recursive: true, force: true });
	});
	await client.connect(new StdioClientTransport({ command, args: [...args, "--workspace", fixture], cwd: tmpdir() }));
	const implicit = await client.callTool({ name: "get_api", arguments: { symbol: "Result" } });
	assert.equal(implicit.isError, undefined);
	const implicitData = payload(implicit);
	assert.equal(implicitData.installedVersion, "0.0.1");
	assert.equal(implicitData.versionMismatch, true);
	assert.ok(implicitData.api);
	const explicit = await client.callTool({ name: "get_api", arguments: { symbol: "Result", version: core.version } });
	assert.equal(explicit.isError, undefined);
	const explicitData = payload(explicit);
	assert.ok(explicitData.api);
	assert.equal(explicitData.versionMismatch, undefined);
	const rejected = await client.callTool({ name: "get_api", arguments: { symbol: "Result", version: "0.0.2" } });
	assert.equal(rejected.isError, true);
	assert.deepEqual(payload(rejected).error, {
		code: "version_unavailable",
		message: "The requested package version is absent from this bundle.",
		requestedVersion: "0.0.2",
		availableVersions: [core.version],
	});
});

test(
	"migration: recognizes imported APIs and produces a compiling replacement",
	{ timeout: 20_000 },
	async ({ onTestFinished }) => {
		const client = new Client({ name: "analysis-test", version: "1.0.0" });
		onTestFinished(() => client.close());
		await client.connect(new StdioClientTransport({ command, args: [...args, "--workspace", workspace], cwd: tmpdir() }));
		const analyzed = payload(
			await client.callTool({
				name: "analyze_usage",
				arguments: {
					code:
						'import { Task as Async, Result } from "@pplnd/core"; Async.Result.tryCatch(fetch("/"), { onError: String }); Async.Result.tryCatch((signal) => fetch("/"), { onError: String }); Result.map((value: number) => Result.make.ok(value));',
				},
			}),
		);
		assert.ok(Array.isArray(analyzed.findings));
		assert.deepEqual(analyzed.findings.map((entry) => entry.code), ["PPLND001", "PPLND003", "PPLND005"]);
		const transformed = payload(await client.callTool({ name: "migration", arguments: { code: 'input ?? "default"' } }));
		assert.ok(Array.isArray(transformed.migrations));
		const { replacement } = z.object({ replacement: z.string() }).parse(transformed.migrations[0]);
		const checked = payload(
			await client.callTool({
				name: "check_snippet",
				arguments: {
					code: `import { Maybe, pipe } from "@pplnd/core"; declare const input: string | null;\n${replacement}`,
				},
			}),
		);
		assert.equal(checked.ok, true);
	},
);

test(
	"migration: returning-try-catch compiles when branches return different types",
	{ timeout: 20_000 },
	async ({ onTestFinished }) => {
		const client = new Client({ name: "migration-branches-test", version: "1.0.0" });
		onTestFinished(() => client.close());
		await client.connect(new StdioClientTransport({ command, args: [...args, "--workspace", workspace], cwd: tmpdir() }));
		const source = `function summarise(raw: string) {
	try { return { ok: true, value: JSON.parse(raw) }; }
	catch (error) { return { ok: false, reason: String(error) }; }
}`;
		const transformed = payload(await client.callTool({ name: "migration", arguments: { code: source } }));
		assert.ok(Array.isArray(transformed.migrations));
		const migration = z.object({ imports: z.array(z.string()), pattern: z.string(), replacement: z.string() }).parse(
			transformed.migrations[0],
		);
		assert.equal(migration.pattern, "returning-try-catch");
		assert.deepEqual(migration.imports, ["Result"]);
		const checked = payload(
			await client.callTool({
				name: "check_snippet",
				arguments: {
					code:
						`import { Result } from "@pplnd/core";\nexport function summarise(raw: string) {\n${migration.replacement}\n}`,
				},
			}),
		);
		assert.equal(checked.ok, true, JSON.stringify(checked.diagnostics));
	},
);

test("migration: preserves contextual return types by offering guidance", async ({ onTestFinished }) => {
	const client = new Client({ name: "migration-context-test", version: "1.0.0" });
	onTestFinished(() => client.close());
	await client.connect(new StdioClientTransport({ command, args, cwd: tmpdir() }));
	const branches = 'try { return { kind: "ready", value: read() }; } catch { return { kind: "failed" }; }';
	for (
		const declaration of [`function load(): Load { ${branches} }`, `const load: () => Load = () => { ${branches} };`]
	) {
		const code = `type Load = { kind: "ready"; value: number } | { kind: "failed" };
declare function read(): number;
${declaration}`;
		const result = payload(await client.callTool({ name: "migration", arguments: { code } }));
		assert.ok(Array.isArray(result.migrations));
		assert.equal(result.migrations.length, 1);
		assert.equal(result.migrations[0].pattern, "try-catch");
		assert.equal(result.migrations[0].replacement, undefined);
	}
});

test("check_snippet: types JSX against the workspace React types", { timeout: 20_000 }, async ({ onTestFinished }) => {
	const client = new Client({ name: "tsx-test", version: "1.0.0" });
	onTestFinished(() => client.close());
	const repositoryRoot = fileURLToPath(new URL("../../..", import.meta.url));
	await client.connect(
		new StdioClientTransport({ command, args: [...args, "--workspace", repositoryRoot], cwd: tmpdir() }),
	);
	const component = payload(
		await client.callTool({
			name: "check_snippet",
			arguments: {
				language: "tsx",
				code: `import { Task } from "@pplnd/core";
import { useLoad } from "@pplnd/react";
const loadProfile = (id: string): Task.Result<"Failed", { readonly id: string }> => Task.Result.make.ok({ id });
export function ProfileView({ id }: { readonly id: string }) {
	const load = useLoad(loadProfile(id));
	return <div>{load.state.kind}</div>;
}`,
			},
		}),
	);
	assert.equal(component.ok, true, JSON.stringify(component.diagnostics));
	assert.equal("jsxTypes" in component, false);
	const genuine = payload(
		await client.callTool({
			name: "check_snippet",
			arguments: {
				language: "tsx",
				code: "export function Broken() { const count: string = 42; return <div>{count}</div>; }",
			},
		}),
	);
	assert.equal(genuine.ok, false);
	assert.ok(Array.isArray(genuine.diagnostics));
	assert.deepEqual(genuine.diagnostics.map((entry: { readonly code: string; }) => entry.code), ["TS2322"]);
});

test(
	"check_snippet: names the missing React types instead of raw TS7026",
	{ timeout: 20_000 },
	async ({ onTestFinished }) => {
		const fixture = mkdtempSync(join(tmpdir(), "pplnd-mcp-nojsx-"));
		mkdirSync(join(fixture, "node_modules", "@pplnd"), { recursive: true });
		symlinkSync(
			fileURLToPath(new URL("../../core/", import.meta.url)),
			join(fixture, "node_modules", "@pplnd", "core"),
			"junction",
		);
		symlinkSync(
			fileURLToPath(new URL("../node_modules/typescript", import.meta.url)),
			join(fixture, "node_modules", "typescript"),
			"junction",
		);
		const client = new Client({ name: "nojsx-test", version: "1.0.0" });
		onTestFinished(async () => {
			await client.close();
			rmSync(fixture, { recursive: true, force: true });
		});
		await client.connect(new StdioClientTransport({ command, args: [...args, "--workspace", fixture], cwd: tmpdir() }));
		const checked = payload(
			await client.callTool({ name: "check_snippet", arguments: { language: "tsx", code: "export const el = <div />;" } }),
		);
		assert.equal(checked.ok, false);
		assert.equal(checked.jsxTypes, "unavailable");
		assert.ok(typeof checked.hint === "string");
		assert.match(checked.hint, /@types\/react/u);
	},
);

test.for(["legacy", "modern"])(
	"HTTP: serves the public tools using %s",
	{ timeout: 10_000 },
	async (era, { onTestFinished }) => {
		const server = spawn(command, [...args, "--http", "0"], { cwd: tmpdir(), stdio: ["ignore", "ignore", "pipe"] });
		const stderr = createInterface({ input: server.stderr });
		const client = new Client(
			{ name: "http-test", version: "1.0.0" },
			{ versionNegotiation: era === "legacy" ? { mode: "legacy" } : { mode: { pin: "2026-07-28" } } },
		);
		onTestFinished(async () => {
			try {
				await client.close();
			} finally {
				server.kill();
			}
		});
		const [line] = await once(stderr, "line");
		const url = new URL(z.string().parse(line).replace("MCP listening at ", ""));
		await client.connect(new StreamableHTTPClientTransport(url));
		assert.equal(client.getProtocolEra(), era);
		assert.deepEqual(
			(await client.listTools()).tools.map(({ name }) => name).sort(),
			[...publicTools, ...analysisTools].sort(),
		);
		assert.ok(payload(await client.callTool({ name: "search", arguments: { query: "Task", limit: 1 } })).results);
		const denied = await fetch(url, { headers: { Origin: "https://untrusted.invalid" } });
		assert.equal(denied.status, 403);
	},
);

test("check_snippet: compiles with a consumer's TypeScript 5.5", { timeout: 15_000 }, async ({ onTestFinished }) => {
	const fixture = mkdtempSync(join(tmpdir(), "pplnd-mcp-ts55-"));
	const modules = join(fixture, "node_modules");
	mkdirSync(join(modules, "@pplnd"), { recursive: true });
	symlinkSync(fileURLToPath(new URL("../../core/", import.meta.url)), join(modules, "@pplnd", "core"), "junction");
	symlinkSync(
		fileURLToPath(new URL("../node_modules/typescript-5.5", import.meta.url)),
		join(modules, "typescript"),
		"junction",
	);
	const client = new Client({ name: "compiler-ts55-test", version: "1.0.0" });
	onTestFinished(async () => {
		await client.close();
		rmSync(fixture, { recursive: true, force: true });
	});
	await client.connect(new StdioClientTransport({ command, args: [...args, "--workspace", fixture], cwd: tmpdir() }));
	const checked = payload(
		await client.callTool({
			name: "check_snippet",
			arguments: {
				code: 'import { Result } from "@pplnd/core"; export const label = Result.make.ok("ready");',
				inferExports: true,
			},
		}),
	);
	assert.equal(checked.ok, true);
	assert.equal(checked.compilerVersion, "5.5.4");
	assert.ok(typeof checked.inferredExports === "string");
	assert.match(checked.inferredExports, /Result\.Ok<string>/u);
});

test("recommend: resolves guide-backed choices across the bundled catalogs", async ({ onTestFinished }) => {
	const client = new Client({ name: "guide-choice-test", version: "1" });
	onTestFinished(() => client.close());
	await client.connect(new StdioClientTransport({ command, args, cwd: tmpdir() }));
	const requirements = [
		"quota-per-attempt",
		"external-json",
		"starts-per-window",
		"concurrent-jobs",
		"exclusive-leases",
		"retry-request",
		"restart-worker",
		"pause-failing-dependency",
		"compensate-steps",
		"dependency-graph",
		"value-with-warning",
		"ordered-history",
		"require-first-item",
		"component-resource",
		"component-load",
		"mounted-polling",
	];
	for (const packageName of ["@pplnd/core", "@pplnd/react"]) {
		const result = await client.callTool({ name: "recommend", arguments: { package: packageName, requirements } });
		const data = z.object({
			decisions: z.array(z.string()),
			otherPackages: z.array(z.unknown()),
			recommendations: z.array(
				z.object({
					requirement: z.string(),
					conditional: z.boolean(),
					symbols: z.array(z.string()).min(1),
					source: z.object({ url: z.string().url() }),
				}),
			),
		}).parse(result.structuredContent);
		assert.equal(data.recommendations.length + data.otherPackages.length, requirements.length);
		assert.ok(data.decisions.some((question) => question.includes("unmount")));
		for (const entry of data.recommendations) {
			assert.equal(
				entry.conditional,
				!["quota-per-attempt", "external-json", "require-first-item"].includes(entry.requirement),
			);
			for (const symbol of entry.symbols) {
				const api = await client.callTool({ name: "get_api", arguments: { package: packageName, symbol } });
				assert.ok(!api.isError, symbol);
			}
		}
	}
});

test("analyze_usage: distinguishes quota placement, JSON trust and loss of a Both value", async ({ onTestFinished }) => {
	const client = new Client({ name: "guide-advice-test", version: "1" });
	onTestFinished(() => client.close());
	await client.connect(new StdioClientTransport({ command, args, cwd: tmpdir() }));
	const code = `import { Json as Wire, RateLimiter, Task, These, pipe } from "@pplnd/core";
Wire.parse<Device>(payload);
Wire.parse(payload);
Wire.parse<unknown>(payload);
const limiter = RateLimiter.make(config);
limiter.run(pipe(request, Task.Result.retry(policy)));
pipe(() => limiter.run(request), Task.Result.retry(policy));
other.run(pipe(request, Task.Result.retry(policy)));
const reading = These.make.both(42, "warm");
pipe(reading, These.chainSecond(update));
pipe(reading, These.mapSecond(format));
pipe(These.make.second("warm"), These.chainSecond(update));
function inspect(reading: Reading) { return pipe(reading, These.chainSecond(update)); }`;
	const analyzed = payload(await client.callTool({ name: "analyze_usage", arguments: { code } }));
	assert.ok(Array.isArray(analyzed.findings));
	assert.deepEqual(analyzed.findings.map((finding) => [finding.code, finding.location.line]), [
		["PPLND006", 2],
		["PPLND007", 6],
		["PPLND008", 10],
	]);
});

test("recommend: selects bus, graph and machine workflows from the caller's requirements", async ({ onTestFinished }) => {
	const client = new Client({ name: "event-workflows", version: "1" });
	onTestFinished(() => client.close());
	await client.connect(new StdioClientTransport({ command, args, cwd: tmpdir() }));
	for (const scenario of [
		{ requirements: ["typed-events", "forward-selected-events"], guide: "guides/event-bus", symbol: "EventBus.forward" },
		{ requirements: ["dependency-graph", "cached-lookups"], guide: "guides/cache", symbol: "Cache.make" },
		{ requirements: ["state-transitions", "pure-transitions"], guide: "guides/machine", symbol: "Machine.to.reducer" },
		{
			requirements: ["typed-events", "state-transitions"],
			guide: "recipes/events-and-state",
			symbol: "Machine.interpret",
		},
	]) {
		const result = payload(
			await client.callTool({ name: "recommend", arguments: { requirements: scenario.requirements } }),
		);
		assert.ok(Array.isArray(result.decisions) && result.decisions.length === 1);
		assert.ok(Array.isArray(result.recommendations));
		assert.ok(
			result.recommendations.some((entry) =>
				entry.guide === scenario.guide && entry.symbols.includes(scenario.symbol) && entry.source?.url
			),
		);
		const api = await client.callTool({ name: "get_api", arguments: { symbol: scenario.symbol } });
		assert.ok(!api.isError);
	}
});

test("analyze_usage: distinguishes awaited delivery, graph execution and effect ownership", async ({ onTestFinished }) => {
	const client = new Client({ name: "event-audit", version: "1" });
	onTestFinished(() => client.close());
	await client.connect(new StdioClientTransport({ command, args, cwd: tmpdir() }));
	const code = `import { EventBus as Bus, Graph, Machine } from "@pplnd/core";
await Bus.emit(bus, event);
Bus.emit(bus, event);
await Graph.run(input);
await Graph.run(input)(graph);
const runForInput = Graph.run(input);
const table = { idle: { entry() {} } };
const machine = Machine.make(table);
Machine.to.reducer(machine);
Machine.interpret(machine, options);
Machine.to.reducer(Machine.make({ idle: { on: { entry: handler } } }));
Machine.to.reducer(Machine.make({ idle: { exit: cleanup } }));
await unrelated.emit(event);`;
	const analyzed = payload(await client.callTool({ name: "analyze_usage", arguments: { code } }));
	assert.ok(Array.isArray(analyzed.findings));
	assert.deepEqual(analyzed.findings.map((item) => [item.code, item.location.line]), [
		["PPLND009", 2],
		["PPLND010", 4],
		["PPLND011", 9],
		["PPLND011", 12],
	]);
});

test("analyze_usage: distinguishes unsettled deferred, truthy text and lossy integer conversion", async ({ onTestFinished }) => {
	const client = new Client({ name: "value-audit", version: "1" });
	onTestFinished(() => client.close());
	await client.connect(new StdioClientTransport({ command, args, cwd: tmpdir() }));
	const code = `import { BigNum, Bool, Deferred } from "@pplnd/core";
Deferred.from.Promise(fetch("/api/orders"));
Deferred.from.Promise(Promise.reject(new Error("unavailable")));
Deferred.from.Promise(loadOrder().then((response) => response.json()));
Deferred.from.Promise(loadOrder().then((response) => response.json(), (error) => report(error)));
Deferred.from.Promise(Promise.resolve(order));
Deferred.race([]);
Deferred.race([first, second]);
Bool.from.truthy("false");
Bool.from.truthy("no");
Bool.from.truthy(flag);
Bool.from.truthy("maybe");
BigNum.from.number(Number(rawText));
BigNum.from.number(42);`;
	const analyzed = payload(await client.callTool({ name: "analyze_usage", arguments: { code } }));
	assert.ok(Array.isArray(analyzed.findings));
	assert.deepEqual(analyzed.findings.map((finding) => [finding.code, finding.location.line]), [
		["PPLND012", 2],
		["PPLND012", 3],
		["PPLND013", 7],
		["PPLND014", 9],
		["PPLND014", 10],
		["PPLND015", 13],
	]);
});

test("analyze_usage: reports repeated State runs and a discarded effect subscription", async ({ onTestFinished }) => {
	const client = new Client({ name: "effect-audit", version: "1" });
	onTestFinished(() => client.close());
	await client.connect(new StdioClientTransport({ command, args, cwd: tmpdir() }));
	const code = `import { EventBus, State } from "@pplnd/core";
import { useEffect } from "react";
State.evaluate(0)(program);
State.execute(0)(program);
State.evaluate(0)(program);
State.evaluate(1)(program);
State.evaluate(0)(otherProgram);
const [value, finalState] = State.run(0)(program);
useEffect(() => {
	EventBus.subscribe(bus, "tick").tap(refresh);
}, [bus]);
useEffect(() => {
	return EventBus.subscribe(bus, "tick").tap(refresh);
}, [bus]);
useEffect(() => {
	const stop = EventBus.subscribe(bus, "tick").tap(refresh);
	return stop;
}, [bus]);
useEffect(() => {
	EventBus.subscribe(bus, ["tick", "tock"]).tap(refresh);
}, [bus]);
const stop = EventBus.subscribe(bus, "tick").tap(refresh);`;
	const analyzed = payload(await client.callTool({ name: "analyze_usage", arguments: { code } }));
	assert.ok(Array.isArray(analyzed.findings));
	assert.deepEqual(analyzed.findings.map((finding) => [finding.code, finding.location.line]), [
		["PPLND016", 4],
		["PPLND016", 5],
		["PPLND017", 10],
	]);
});

test("analyze_usage: recovers from semantic errors and migration refuses to rewrite them", async ({ onTestFinished }) => {
	const client = new Client({ name: "recovery-audit", version: "1" });
	onTestFinished(() => client.close());
	await client.connect(new StdioClientTransport({ command, args, cwd: tmpdir() }));
	const code = `import { Deferred } from "@pplnd/core";
let attempt = 1;
let attempt = 2;
Deferred.from.Promise(fetch("/api/orders"));`;
	const analyzed = payload(await client.callTool({ name: "analyze_usage", arguments: { code } }));
	assert.ok(Array.isArray(analyzed.findings));
	assert.deepEqual(analyzed.findings.map((finding) => finding.code), ["PPLND012"]);

	const structural = await client.callTool({ name: "analyze_usage", arguments: { code: "const total = ;" } });
	assert.equal(structural.isError, true);
	const broken = z.object({
		error: z.object({ code: z.literal("syntax_error"), message: z.string(), line: z.number(), column: z.number() }),
	}).parse(structural.structuredContent);
	assert.ok(broken.error.message.length > 0);

	const rewrite = await client.callTool({ name: "migration", arguments: { code } });
	assert.equal(rewrite.isError, true);
	const refusal = z.object({ error: z.object({ code: z.literal("syntax_error") }) }).parse(rewrite.structuredContent);
	assert.ok(refusal.error);
});

test("recommend: resolves sibling-module decisions from outcome-phrased requirements", async ({ onTestFinished }) => {
	const client = new Client({ name: "sibling-choice-test", version: "1" });
	onTestFinished(() => client.close());
	await client.connect(new StdioClientTransport({ command, args, cwd: tmpdir() }));
	for (const scenario of [
		{
			requirements: ["fixed-environment", "threaded-state", "paired-outputs"],
			guide: "guides/state",
			symbol: "State.run",
		},
		{
			requirements: ["boolean-check", "narrowed-type", "distinct-identity"],
			guide: "guides/refinement",
			symbol: "Refinement.compose",
		},
		{
			requirements: ["ordered-list", "string-keyed-record", "arbitrary-key-map", "membership-set"],
			guide: "guides/dict",
			symbol: "Dict",
		},
		{
			requirements: ["reused-equality", "reused-ordering", "merge-rule"],
			guide: "guides/combinable",
			symbol: "Combinable.combineAll",
		},
		{
			requirements: ["boolean-config", "time-quantity-config"],
			guide: "guides/duration",
			symbol: "Duration.milliseconds",
		},
		{ requirements: ["await-running-work", "typed-async"], guide: "guides/deferred", symbol: "Deferred.from.Promise" },
	]) {
		const result = z.object({
			decisions: z.array(z.string()),
			recommendations: z.array(
				z.object({ guide: z.string(), symbols: z.array(z.string()).min(1), source: z.object({ url: z.string().url() }) }),
			),
		}).parse(
			(await client.callTool({ name: "recommend", arguments: { requirements: scenario.requirements } })).structuredContent,
		);
		assert.ok(Array.isArray(result.decisions) && result.decisions.length === 1, scenario.guide);
		assert.ok(
			result.recommendations.some((entry) =>
				entry.guide === scenario.guide && entry.symbols.includes(scenario.symbol) && entry.source.url
			),
			scenario.guide,
		);
	}
	const react = z.object({
		decisions: z.array(z.string()),
		recommendations: z.array(z.object({ requirement: z.string(), symbols: z.array(z.string()).min(1) })),
	}).parse(
		(await client.callTool({
			name: "recommend",
			arguments: {
				package: "@pplnd/react",
				requirements: ["react-actor-state", "owned-actor-state", "component-event-subscription"],
			},
		})).structuredContent,
	);
	assert.ok(react.decisions.some((question) => question.includes("lifetime")));
	assert.deepEqual(react.recommendations.map((entry) => entry.symbols[0]).sort(), [
		"useActor",
		"useEventBus",
		"useMachine",
	]);
	const progress = z.object({
		decisions: z.array(z.string()),
		otherPackages: z.array(z.object({ requirement: z.string(), package: z.string() })),
		recommendations: z.array(z.object({ requirement: z.string(), package: z.string() })),
	}).parse(
		(await client.callTool({ name: "recommend", arguments: { requirements: ["request-progress", "component-load"] } }))
			.structuredContent,
	);
	assert.equal(progress.decisions.length, 0);
	assert.deepEqual(progress.recommendations.map((entry) => [entry.requirement, entry.package]), [
		["request-progress", "@pplnd/core"],
		["component-load", "@pplnd/react"],
	]);
	assert.deepEqual(progress.otherPackages, []);
});

test("lookup: crosses the package boundary when no package is named and hints when one is", async ({ onTestFinished }) => {
	const client = new Client({ name: "cross-package-test", version: "1" });
	onTestFinished(() => client.close());
	await client.connect(new StdioClientTransport({ command, args, cwd: tmpdir() }));
	const anyPackage = z.looseObject({
		package: z.enum(["@pplnd/core", "@pplnd/react"]),
		version: z.string(),
		results: z.array(z.looseObject({ kind: z.string(), id: z.string(), package: z.string() })).optional(),
		recommendations: z.array(z.looseObject({ requirement: z.string(), package: z.string() })).optional(),
		otherPackages: z.array(z.looseObject({ requirement: z.string(), package: z.string() })).optional(),
		error: z.looseObject({ code: z.string(), message: z.string(), availableIn: z.string().optional() }).optional(),
	});
	const anyPayload = (result: Awaited<ReturnType<Client["callTool"]>>) => {
		const text = result.content.find((item) => item.type === "text");
		assert.ok(text);
		const data = anyPackage.parse(result.structuredContent);
		assert.deepEqual(JSON.parse(text.text), result.structuredContent);
		return data;
	};

	const search = anyPayload(await client.callTool({ name: "search", arguments: { query: "useOp" } }));
	assert.ok(search.results);
	assert.deepEqual(search.results.slice(0, 1).map((entry) => [entry.kind, entry.id, entry.package]), [[
		"api",
		"useOp",
		"@pplnd/react",
	]]);

	const api = anyPayload(await client.callTool({ name: "get_api", arguments: { symbol: "useOp" } }));
	assert.equal(api.package, "@pplnd/react");
	const hinted = await client.callTool({ name: "get_api", arguments: { symbol: "useOp", package: "@pplnd/core" } });
	assert.equal(hinted.isError, true);
	assert.equal(anyPayload(hinted).error?.availableIn, "@pplnd/react");

	const guide = anyPayload(await client.callTool({ name: "get_guide", arguments: { id: "guides/use-op" } }));
	assert.equal(guide.package, "@pplnd/react");
	const guideHint = await client.callTool({
		name: "get_guide",
		arguments: { id: "guides/use-op", package: "@pplnd/core" },
	});
	assert.equal(guideHint.isError, true);
	assert.equal(anyPayload(guideHint).error?.availableIn, "@pplnd/react");

	const example = anyPayload(
		await client.callTool({ name: "get_examples", arguments: { id: "examples/customer-search" } }),
	);
	assert.equal(example.package, "@pplnd/react");

	const recommend = anyPayload(
		await client.callTool({ name: "recommend", arguments: { requirements: ["request-progress", "component-load"] } }),
	);
	assert.ok(recommend.recommendations);
	assert.deepEqual(recommend.recommendations.map((entry) => [entry.requirement, entry.package]), [
		["request-progress", "@pplnd/core"],
		["component-load", "@pplnd/react"],
	]);
	assert.deepEqual(recommend.otherPackages, []);
});

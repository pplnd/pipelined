import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "vitest";
import { checkSnippet, diagnostics, inheritedCompilerOptions } from "../src/compiler.ts";
import { resolveWorkspace, type Workspace } from "../src/workspace.ts";

const workspaceDirectory = fileURLToPath(new URL("../", import.meta.url));
const workspace = resolveWorkspace(workspaceDirectory);
type CheckResult = Awaited<ReturnType<typeof checkSnippet>>;

function assertChecked(result: CheckResult): Extract<CheckResult, { ok: boolean; }> {
	if (!("ok" in result)) {
		assert.fail(JSON.stringify(result));
	}
	return result;
}

function fakeCompilerDirectory(t: { readonly onTestFinished: (hook: () => void) => void; }, prefix: string): string {
	const directory = mkdtempSync(join(tmpdir(), prefix));
	t.onTestFinished(() => rmSync(directory, { force: true, recursive: true }));
	return directory;
}

function fakeCompilerWorkspace(
	t: { readonly onTestFinished: (hook: () => void) => void; },
	prefix: string,
	script: string,
): Workspace {
	const directory = fakeCompilerDirectory(t, prefix);
	writeFileSync(
		join(directory, "package.json"),
		JSON.stringify({ name: "typescript", version: "0.0.0", bin: { tsc: "bin/tsc" } }),
	);
	mkdirSync(join(directory, "bin"), { recursive: true });
	writeFileSync(join(directory, "bin", "tsc"), script);
	return {
		root: tmpdir(),
		installed: workspace.installed,
		types: new Map(),
		nodeTypes: undefined,
		compiler: { directory, version: "0.0.0", bin: { tsc: "bin/tsc" } },
		tsconfig: undefined,
	};
}

test("inheritedCompilerOptions: defaults to a strict ES2022 fixture and inherits the workspace flags", () => {
	const defaults = inheritedCompilerOptions(undefined);
	assert.equal(defaults.strict, true);
	assert.equal(defaults.noUncheckedIndexedAccess, false);
	assert.deepEqual(defaults.lib, ["ESNext", "DOM"]);
	assert.equal(defaults.target, "ES2022");
	const inherited = inheritedCompilerOptions({
		strict: false,
		noUncheckedIndexedAccess: true,
		module: "commonjs",
		paths: { "x": [] },
	});
	assert.equal(inherited.strict, false);
	assert.equal(inherited.noImplicitAny, false);
	assert.equal(inherited.noUncheckedIndexedAccess, true);
	// Module settings, aliases and plugins stay package-only.
	assert.equal(inherited.module, undefined);
	assert.equal(inherited.paths, undefined);
	const member = inheritedCompilerOptions({ noImplicitAny: true });
	assert.equal(member.noImplicitAny, true);
	assert.equal(member.strict, true);
});

test("diagnostics: parses compiler lines and folds indented continuations", () => {
	const parsed = diagnostics(`snippet.ts(2,3): error TS2339: Property 'ok' does not exist.
  The containing type has no such member.
snippet.ts(3,1): warning TS9000: something.`);
	assert.deepEqual(parsed, [
		{
			category: "error",
			code: "TS2339",
			line: 2,
			column: 3,
			message: "Property 'ok' does not exist.\n  The containing type has no such member.",
		},
		{ category: "warning", code: "TS9000", line: 3, column: 1, message: "something." },
	]);
	assert.deepEqual(diagnostics("error TS9999: no position."), [{
		category: "error",
		code: "TS9999",
		message: "no position.",
	}]);
	assert.deepEqual(diagnostics(""), []);
});

test("checkSnippet: reports compiler diagnostics and inferred exports against the workspace", async () => {
	const checked = await checkSnippet(
		workspace,
		'import { Result } from "@pplnd/core"; export const label = Result.make.ok("ready");',
		"ts",
		true,
	);
	const outcome = assertChecked(checked);
	assert.equal(outcome.ok, true);
	if (!("compilerOptionsSource" in outcome) || !("compilerOptions" in outcome)) {
		assert.fail(JSON.stringify(outcome));
	}
	assert.equal(outcome.compilerOptionsSource, "tsconfig.json");
	const options = JSON.parse(JSON.stringify(outcome.compilerOptions)) as Record<string, unknown>;
	assert.equal(options.noUncheckedIndexedAccess, true);
	assert.ok("inferredExports" in outcome);
	assert.match(outcome.inferredExports, /declare const label: .*Result\.Ok<string>/u);
});

test("checkSnippet: reports diagnostics and keeps node globals available", async () => {
	const invalid = await checkSnippet(
		workspace,
		'import { Result } from "@pplnd/core"; Result.ok("ready");',
		"ts",
		false,
	);
	const outcome = assertChecked(invalid);
	assert.equal(outcome.ok, false);
	assert.equal(outcome.diagnostics[0]?.code, "TS2339");
	const nodeSnippet = assertChecked(
		await checkSnippet(workspace, 'export const home = process.env.HOME ?? "";', "ts", false),
	);
	assert.deepEqual(nodeSnippet.diagnostics, []);
});

test("checkSnippet: names the missing ambient types instead of raw diagnostics", async () => {
	const bare: Workspace = {
		root: tmpdir(),
		installed: workspace.installed,
		types: new Map(),
		nodeTypes: undefined,
		compiler: workspace.compiler,
		tsconfig: undefined,
	};
	const tsx = assertChecked(await checkSnippet(bare, "export const el = <div />;", "tsx", false));
	if (!("jsxTypes" in tsx) || !("nodeTypes" in tsx) || !("hint" in tsx) || typeof tsx.hint !== "string") {
		assert.fail(JSON.stringify(tsx));
	}
	assert.equal(tsx.jsxTypes, "unavailable");
	assert.equal(tsx.nodeTypes, "unavailable");
	assert.match(tsx.hint, /@types\/react/u);
	assert.match(tsx.hint, /@types\/node/u);
	const plain = assertChecked(await checkSnippet(bare, "export const value = 1;", "ts", false));
	if (!("nodeTypes" in plain)) {
		assert.fail(JSON.stringify(plain));
	}
	assert.equal(plain.nodeTypes, "unavailable");
	assert.equal("jsxTypes" in plain, false);
});

test("checkSnippet: reports an unavailable compiler with the standard reply shape", async () => {
	for (
		const [compiler, message] of [
			[undefined, "TypeScript is not installed in the configured workspace."],
			[{ directory: tmpdir(), version: "0.0.0" }, "The installed TypeScript package declares no `tsc` entry point."],
		] as const
	) {
		const bare: Workspace = {
			root: tmpdir(),
			installed: new Map(),
			types: new Map(),
			nodeTypes: undefined,
			compiler,
			tsconfig: undefined,
		};
		const unavailable = await checkSnippet(bare, "export const value = 1;", "ts", false);
		assert.equal(unavailable.ok, false);
		assert.deepEqual(unavailable.diagnostics, []);
		assert.deepEqual(unavailable.error, { code: "compiler_unavailable", message });
	}
});

test(
	"checkSnippet: reports a compiler that exceeds the time limit",
	{ timeout: 20_000 },
	async ({ onTestFinished }) => {
		const slow = fakeCompilerDirectory({ onTestFinished }, "pplnd-mcp-slow-");
		writeFileSync(
			join(slow, "package.json"),
			JSON.stringify({ name: "typescript", version: "0.0.0", bin: { tsc: "bin/tsc" } }),
		);
		mkdirSync(join(slow, "bin"), { recursive: true });
		writeFileSync(join(slow, "bin", "tsc"), "setTimeout(() => {}, 60000);\n");
		const bare: Workspace = {
			root: tmpdir(),
			installed: workspace.installed,
			types: new Map(),
			nodeTypes: undefined,
			compiler: { directory: slow, version: "0.0.0", bin: { tsc: "bin/tsc" } },
			tsconfig: undefined,
		};
		const timedOut = await checkSnippet(bare, "export const value = 1;", "ts", false);

		assert.equal(timedOut.ok, false);
		assert.deepEqual(timedOut.diagnostics, []);
		assert.deepEqual(timedOut.error, { code: "compiler_timeout", message: "TypeScript exceeded the check time limit." });
	},
);

test("checkSnippet: reports a cancelled compiler run", async () => {
	const signal = AbortSignal.abort();
	const cancelled = await checkSnippet(workspace, "export const value = 1;", "ts", false, signal);
	assert.deepEqual(cancelled.error, { code: "compiler_cancelled", message: "The client cancelled the compiler check." });
});

test("checkSnippet: reports a compiler that stops without diagnostics", async ({ onTestFinished }) => {
	const failing = fakeCompilerDirectory({ onTestFinished }, "pplnd-mcp-silent-");
	writeFileSync(
		join(failing, "package.json"),
		JSON.stringify({ name: "typescript", version: "0.0.0", bin: { tsc: "bin/tsc" } }),
	);
	mkdirSync(join(failing, "bin"), { recursive: true });
	writeFileSync(join(failing, "bin", "tsc"), "process.exit(1);\n");
	const bare: Workspace = {
		root: tmpdir(),
		installed: workspace.installed,
		types: new Map(),
		nodeTypes: undefined,
		compiler: { directory: failing, version: "0.0.0", bin: { tsc: "bin/tsc" } },
		tsconfig: undefined,
	};
	const silent = await checkSnippet(bare, "export const value = 1;", "ts", false);
	assert.deepEqual(silent.error, {
		code: "compiler_failed",
		message: "TypeScript stopped before reporting diagnostics.",
	});
});

test("checkSnippet: reports declaration emit failures separately from the check", async ({ onTestFinished }) => {
	const parsed = assertChecked(
		await checkSnippet(
			fakeCompilerWorkspace(
				{ onTestFinished },
				"pplnd-mcp-infer-",
				'if (process.argv.includes("--noEmit")) { process.exit(0); }\nprocess.stdout.write("snippet.ts(1,1): error TS4023: The inferred type cannot be named.\\n");\nprocess.exit(1);\n',
			),
			"export const value = 1;",
			"ts",
			true,
		),
	);
	assert.equal(parsed.ok, true);
	if (!("inferenceDiagnostics" in parsed)) {
		assert.fail(JSON.stringify(parsed));
	}
	assert.equal(parsed.inferenceDiagnostics[0]?.code, "TS4023");

	const silent = assertChecked(
		await checkSnippet(
			fakeCompilerWorkspace(
				{ onTestFinished },
				"pplnd-mcp-infer2-",
				'process.exit(process.argv.includes("--noEmit") ? 0 : 1);\n',
			),
			"export const value = 1;",
			"ts",
			true,
		),
	);
	assert.equal(silent.ok, true);
	if (!("inferenceDiagnostics" in silent)) {
		assert.fail(JSON.stringify(silent));
	}
	assert.deepEqual(silent.inferenceDiagnostics, []);
});

test("checkSnippet: links the workspace react types for tsx snippets", async () => {
	const component = assertChecked(
		await checkSnippet(
			workspace,
			`import { Task } from "@pplnd/core";
import { useLoad } from "@pplnd/react";
const loadProfile = (id: string): Task.Result<"Failed", { readonly id: string }> => Task.Result.make.ok({ id });
export function ProfileView({ id }: { readonly id: string }) {
	const load = useLoad(loadProfile(id));
	return <div>{load.state.kind}</div>;
}`,
			"tsx",
			false,
		),
	);
	assert.equal(component.ok, true, JSON.stringify(component.diagnostics ?? component));
});

test("checkSnippet: reports a compiler binary that cannot start", async ({ onTestFinished }) => {
	const failing = fakeCompilerDirectory({ onTestFinished }, "pplnd-mcp-nobin-");
	const bare: Workspace = {
		root: tmpdir(),
		installed: workspace.installed,
		types: new Map(),
		nodeTypes: undefined,
		compiler: { directory: failing, version: "0.0.0", bin: { tsc: "bin/missing" } },
		tsconfig: undefined,
	};
	const failed = await checkSnippet(bare, "export const value = 1;", "ts", false);
	assert.deepEqual(failed.error, {
		code: "compiler_failed",
		message: "TypeScript stopped before reporting diagnostics.",
	});
});

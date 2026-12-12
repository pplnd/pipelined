import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "vitest";
import {
	firstInstallation,
	installationEntries,
	resolveWorkspace,
	searchDirectories,
	searchInstalled,
	searchLinkedType,
	showCompilerOptions,
	workspacePackageDirectories,
} from "../src/workspace.ts";

const repositoryRoot = fileURLToPath(new URL("../../..", import.meta.url));

function fixture(t: { readonly onTestFinished: (hook: () => void) => void; }): string {
	const root = mkdtempSync(join(tmpdir(), "pplnd-mcp-workspace-"));
	t.onTestFinished(() => rmSync(root, { force: true, recursive: true }));
	return root;
}

function writePackage(directory: string, name: string, version: string, bin?: { readonly tsc: string; }) {
	mkdirSync(directory, { recursive: true });
	writeFileSync(
		join(directory, "package.json"),
		JSON.stringify(bin === undefined ? { name, version } : { name, version, bin }),
	);
	if (bin) {
		mkdirSync(join(directory, bin.tsc.split("/").slice(0, -1).join("/")), { recursive: true });
		writeFileSync(join(directory, bin.tsc), `process.stdout.write(process.env.FAKE_TSC_OUTPUT ?? "");\n`);
	}
}

test("resolveWorkspace: resolves the monorepo packages, compiler, and tsconfig from the repository root", () => {
	const workspace = resolveWorkspace(repositoryRoot);
	const core: { readonly version: string; } = JSON.parse(
		readFileSync(join(repositoryRoot, "packages", "core", "package.json"), "utf8"),
	);
	const typescript: { readonly version: string; } = JSON.parse(
		readFileSync(join(repositoryRoot, "node_modules", "typescript", "package.json"), "utf8"),
	);
	assert.equal(workspace.installed.get("@pplnd/core")?.version, core.version);
	assert.equal(workspace.installed.get("@pplnd/react")?.version, core.version);
	assert.equal(workspace.compiler?.version, typescript.version);
	assert.ok(workspace.nodeTypes);
	assert.ok(workspace.types.has("react"));
	assert.equal(workspace.tsconfig?.strict, true);
	assert.deepEqual(workspace.tsconfig?.lib, ["esnext", "dom"]);
});

const require = createRequire(import.meta.url);

test("resolveWorkspace: prefers an installed node_modules copy over a hoisted fallback", ({ onTestFinished }) => {
	const root = fixture({ onTestFinished });
	writePackage(join(root, "node_modules", "@pplnd", "core"), "@pplnd/core", "1.0.0");
	const workspace = resolveWorkspace(root);
	assert.equal(workspace.installed.get("@pplnd/core")?.version, "1.0.0");
	assert.equal(workspace.compiler, undefined);
	assert.equal(workspace.tsconfig, undefined);
});

test("searchInstalled: falls back to the workspace packages when node resolution finds nothing", ({ onTestFinished }) => {
	const root = fixture({ onTestFinished });
	writePackage(join(root, "packages", "core"), "@pplnd/core", "9.9.9");
	assert.equal(searchInstalled("@pplnd/core", root, [])?.version, "9.9.9");
	assert.equal(searchInstalled("@pplnd/react", root, []), undefined);
});

test("searchInstalled: prefers node resolution over the workspace packages", ({ onTestFinished }) => {
	const root = fixture({ onTestFinished });
	writePackage(join(root, "node_modules", "@pplnd", "core"), "@pplnd/core", "1.0.0");
	writePackage(join(root, "packages", "core"), "@pplnd/core", "9.9.9");
	assert.equal(searchInstalled("@pplnd/core", root, [join(root, "node_modules", "@pplnd", "core")])?.version, "1.0.0");
});

test("searchLinkedType: finds a type package linked under a workspace package", ({ onTestFinished }) => {
	const root = fixture({ onTestFinished });
	writePackage(join(root, "packages", "react", "node_modules", "@types", "react"), "@types/react", "19.3.0");
	writePackage(join(root, "packages", "react", "node_modules", "react"), "react", "19.3.1");
	assert.equal(searchLinkedType("@types/react", root, [])?.version, "19.3.0");
	assert.equal(searchLinkedType("react", root, [])?.version, "19.3.1");
	assert.equal(searchLinkedType("react-dom", root, []), undefined);
});

test("searchLinkedType: prefers node resolution over the workspace packages", ({ onTestFinished }) => {
	const root = fixture({ onTestFinished });
	writePackage(join(root, "packages", "react", "node_modules", "react"), "react", "19.3.1");
	const linked = join(root, "node_modules", "react");
	writePackage(linked, "react", "20.0.0");
	assert.equal(searchLinkedType("react", root, [linked])?.version, "20.0.0");
});

test("workspacePackageDirectories: lists package directories and tolerates a missing directory", ({ onTestFinished }) => {
	const root = fixture({ onTestFinished });
	assert.deepEqual(workspacePackageDirectories(root), []);
	writePackage(join(root, "packages", "core"), "@pplnd/core", "1.0.0");
	writeFileSync(join(root, "packages", "notes.txt"), "");
	assert.deepEqual(workspacePackageDirectories(root), [join(root, "packages", "core")]);
});

test("firstInstallation: walks the directories in order, skipping absent candidates", ({ onTestFinished }) => {
	const root = fixture({ onTestFinished });
	writePackage(join(root, "later"), "@pplnd/core", "1.0.0");
	assert.equal(firstInstallation("@pplnd/core", [join(root, "absent"), join(root, "later")])?.version, "1.0.0");
	assert.equal(firstInstallation("@pplnd/core", [join(root, "absent")]), undefined);
	// A corrupt candidate is skipped, not fatal: a broken manifest anywhere in the search paths
	// must not crash resolution.
	mkdirSync(join(root, "broken"), { recursive: true });
	writeFileSync(join(root, "broken", "package.json"), "{");
	assert.equal(firstInstallation("@pplnd/core", [join(root, "broken"), join(root, "later")])?.version, "1.0.0");
});

test("installationEntries: keeps only resolved names in declared order", ({ onTestFinished }) => {
	const found = fixture({ onTestFinished });
	writePackage(join(found, "b"), "b", "1");
	const entries = installationEntries(["a", "b"], (name) => firstInstallation(name, [join(found, name)]));
	assert.deepEqual(entries.map(([name]) => name), ["b"]);
});

test("searchDirectories: builtin modules resolve from no directory, packages do not", () => {
	assert.deepEqual(searchDirectories("node:fs", require), []);
	assert.ok(searchDirectories("@pplnd/core", require).length > 0);
});

function typescriptInstallation(): { readonly directory: string; readonly version: string; } {
	const compilerRoot = fileURLToPath(new URL("../node_modules/typescript/", import.meta.url));
	return { directory: compilerRoot, version: "probe" };
}

test("showCompilerOptions: reads the resolved compiler options of the workspace tsconfig", () => {
	const options = showCompilerOptions(repositoryRoot, typescriptInstallation());
	assert.equal(options?.strict, true);
	assert.ok(Array.isArray(options?.lib));
});

test("showCompilerOptions: a workspace without a tsconfig yields nothing", ({ onTestFinished }) => {
	assert.equal(showCompilerOptions(fixture({ onTestFinished }), typescriptInstallation()), undefined);
});

test("showCompilerOptions: a malformed tsconfig yields an empty option set", ({ onTestFinished }) => {
	const root = fixture({ onTestFinished });
	mkdirSync(root, { recursive: true });
	writeFileSync(join(root, "tsconfig.json"), "{ not json");
	assert.deepEqual(showCompilerOptions(root, typescriptInstallation()), {});
});

test("showCompilerOptions: rejects compiler output that is not a compilerOptions object", ({ onTestFinished }) => {
	const root = fixture({ onTestFinished });
	writeFileSync(join(root, "tsconfig.json"), "{}");
	for (const output of ["not json", "null", "[1]", '{"compilerOptions":[1]}', ""]) {
		const compilerDirectory = mkdtempSync(join(tmpdir(), "pplnd-mcp-fake-ts-"));
		onTestFinished(() => rmSync(compilerDirectory, { force: true, recursive: true }));
		writePackage(compilerDirectory, "typescript", "1.0.0", { tsc: "bin/tsc" });
		writeFileSync(join(compilerDirectory, "bin", "tsc"), `process.stdout.write(${JSON.stringify(output)});\n`);
		assert.equal(
			showCompilerOptions(root, { directory: compilerDirectory, version: "1.0.0", bin: { tsc: "bin/tsc" } }),
			undefined,
			output,
		);
	}
});

test("showCompilerOptions: parses a plain compilerOptions object and tolerates a missing bin", ({ onTestFinished }) => {
	const root = fixture({ onTestFinished });
	writeFileSync(join(root, "tsconfig.json"), "{}");
	const compilerDirectory = mkdtempSync(join(tmpdir(), "pplnd-mcp-fake-ts-"));
	onTestFinished(() => rmSync(compilerDirectory, { force: true, recursive: true }));
	writePackage(compilerDirectory, "typescript", "1.0.0", { tsc: "bin/tsc" });
	writeFileSync(
		join(compilerDirectory, "bin", "tsc"),
		`process.stdout.write('{"compilerOptions":{"strict":false}}');\n`,
	);
	assert.deepEqual(
		showCompilerOptions(root, { directory: compilerDirectory, version: "1.0.0", bin: { tsc: "bin/tsc" } }),
		{ strict: false },
	);
	const binless = fixture({ onTestFinished });
	writePackage(join(binless, "typescript"), "typescript", "1.0.0");
	assert.equal(showCompilerOptions(root, { directory: join(binless, "typescript"), version: "1.0.0" }), undefined);
});

test("resolveWorkspace: resolves a workspace compiler from the packages directory", ({ onTestFinished }) => {
	const root = fixture({ onTestFinished });
	writePackage(join(root, "packages", "typescript"), "typescript", "9.9.9");
	const workspace = resolveWorkspace(root);
	assert.equal(workspace.compiler?.version, "9.9.9");
	assert.equal(workspace.installed.has("@pplnd/core"), true);
});

test("resolveWorkspace: throws for a missing directory", ({ onTestFinished }) => {
	assert.throws(() => resolveWorkspace(join(fixture({ onTestFinished }), "absent")), /ENOENT/u);
});

test("resolveWorkspace: links a nested node_modules type target for jsx snippets", ({ onTestFinished }) => {
	const root = fixture({ onTestFinished });
	const scope = join(root, "node_modules", "@pplnd");
	mkdirSync(scope, { recursive: true });
	symlinkSync(join(repositoryRoot, "packages", "core"), join(scope, "core"), "junction");
	const workspace = resolveWorkspace(root);
	assert.equal(workspace.installed.get("@pplnd/core")?.directory, join(repositoryRoot, "packages", "core"));
});

test("resolveWorkspace: surfaces unreadable workspace package directories", ({ onTestFinished }) => {
	const root = fixture({ onTestFinished });
	writeFileSync(join(root, "packages"), "");
	assert.throws(() => resolveWorkspace(root), /ENOTDIR/u);
});

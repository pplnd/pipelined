import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "vitest";
import { CliError, startup, usage } from "../src/main.ts";

test("startup: serves stdio by default and with a workspace", () => {
	assert.deepEqual(startup([]), { kind: "stdio", workspace: undefined });
	const repositoryRoot = fileURLToPath(new URL("../../..", import.meta.url));
	const plan = startup(["--workspace", repositoryRoot]);
	assert.equal(plan.kind, "stdio");
	assert.ok(plan.kind === "stdio" && plan.workspace?.compiler);
});

test("startup: prints usage for --help before touching the workspace", () => {
	assert.deepEqual(startup(["--workspace", join(tmpdir(), "absent"), "--help"]), { kind: "help" });
	assert.match(usage, /--workspace <directory>/u);
	assert.match(usage, /Exit codes:/u);
});

test("startup: rejects conflicting and dangling transport arguments", () => {
	assert.throws(() => startup(["--http", "3000", "--workspace", "."]), CliError);
	assert.throws(() => startup(["--http-hostname", "proxy.example.com"]), CliError);
	const http = startup(["--http", "3000"]);
	assert.deepEqual(http, { kind: "http", port: 3000, hostname: undefined });
	const hostname = startup(["--http", "0", "--http-hostname", "Proxy.Example.COM"]);
	assert.deepEqual(hostname, { kind: "http", port: 0, hostname: "proxy.example.com" });
});

test("startup: rejects an invalid port and hostname with a usage error", () => {
	for (const argv of [["--http", "x"], ["--http", "70000"], ["--http", "3000", "--http-hostname", "bad_host"]]) {
		assert.throws(() => startup(argv), (error: unknown) => error instanceof CliError && error.exitCode === 2);
	}
});

test("startup: distinguishes a missing workspace directory from a usage error", () => {
	assert.throws(() => startup(["--workspace", join(tmpdir(), "definitely-absent")]), (error: unknown) => {
		assert.ok(error instanceof CliError);
		assert.equal(error.exitCode, 3);
		assert.match(error.message, /Workspace directory not found/u);
		return true;
	});
});

test("startup: rejects unknown options as plain argument errors", () => {
	assert.throws(() => startup(["--bogus"]), /Unknown option/u);
});

test("startup: skips corrupt manifests instead of failing startup", ({ onTestFinished }) => {
	const root = mkdtempSync(join(tmpdir(), "pplnd-mcp-main-corrupt-"));
	onTestFinished(() => rmSync(root, { force: true, recursive: true }));
	mkdirSync(join(root, "node_modules", "@pplnd", "core"), { recursive: true });
	writeFileSync(join(root, "node_modules", "@pplnd", "core", "package.json"), "{");
	const plan = startup(["--workspace", root]);
	assert.equal(plan.kind, "stdio");
});

#!/usr/bin/env node
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { readFileSync } from "node:fs";
import { CliError, startup, usage } from "./main.ts";
import { createServerFactory } from "./server.ts";
import type { Snapshot } from "./snapshot.ts";
import { serveHttp } from "./transports/http.ts";

// Replaced with the manifest version at bundle time so the CLI has no package.json dependency.
declare const PPLND_MCP_VERSION: string;

const loadSnapshot = (): Snapshot =>
	JSON.parse(readFileSync(new URL("./snapshot.json", import.meta.url), "utf8")) as Snapshot;

try {
	const plan = startup(process.argv.slice(2));
	if (plan.kind === "help") {
		process.stdout.write(`${usage}\n`);
	} else if (plan.kind === "http") {
		const snapshot = loadSnapshot();
		serveHttp(createServerFactory(snapshot, PPLND_MCP_VERSION, { kind: "http" }), plan.port, plan.hostname);
	} else {
		const snapshot = loadSnapshot();
		serveStdio(createServerFactory(snapshot, PPLND_MCP_VERSION, { kind: "stdio", workspace: plan.workspace }));
	}
} catch (error) {
	process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
	process.exitCode = error instanceof CliError ? error.exitCode : 2;
}

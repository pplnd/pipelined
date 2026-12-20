import { parseArgs } from "node:util";
import * as z from "zod/v4";
import { resolveWorkspace, type Workspace } from "./workspace.ts";

export const usage = `pplnd-mcp — versioned pipelined documentation and API lookup for MCP clients

Usage:
  cli.js [--workspace <directory>]
      Serve the stdio transport. --workspace points at a consumer project for installed-version
      detection and the local compiler tools.
  cli.js --http <port> [--http-hostname <hostname>]
      Serve the catalog tools over HTTP on 127.0.0.1:<port>/mcp. --http-hostname adds a reverse
      proxy's public hostname to the accepted Host and Origin headers.
  cli.js --help
      Print this message.

Exit codes:
  0  running, or --help printed
  2  invalid arguments, or the bundled snapshot is missing
  3  the --workspace directory does not exist`;

export type Startup = { readonly kind: "help"; } | { readonly kind: "stdio"; readonly workspace?: Workspace; } | {
	readonly kind: "http";
	readonly port: number;
	readonly hostname?: string;
};

export class CliError extends Error {
	readonly exitCode: number;

	constructor(message: string, exitCode = 2) {
		super(message);
		this.exitCode = exitCode;
	}
}

export function startup(argv: readonly string[]): Startup {
	const { values } = parseArgs({
		args: argv,
		options: {
			workspace: { type: "string" },
			http: { type: "string" },
			"http-hostname": { type: "string" },
			help: { type: "boolean" },
		},
	});
	if (values.help) {
		return { kind: "help" };
	}
	if (values.http !== undefined && values.workspace !== undefined) {
		throw new CliError("--http and --workspace are mutually exclusive; the HTTP transport serves the catalog only.");
	}
	if (values["http-hostname"] !== undefined && values.http === undefined) {
		throw new CliError("Use --http-hostname with --http.");
	}
	if (values.http === undefined) {
		try {
			return { kind: "stdio", workspace: values.workspace === undefined ? undefined : resolveWorkspace(values.workspace) };
		} catch {
			// Resolution failures (missing directory, a path component that is a file) are all
			// "the workspace is not there" from the caller's point of view.
			throw new CliError(`Workspace directory not found: ${values.workspace}`, 3);
		}
	}
	const port = z.string().regex(/^\d+$/u).transform(Number).pipe(z.number().int().min(0).max(65535)).safeParse(
		values.http,
	);
	if (!port.success) {
		throw new CliError(`Invalid --http port: ${values.http}`);
	}
	const hostname = z.string().regex(/^[a-z0-9.-]+$/iu).optional().safeParse(values["http-hostname"]);
	if (!hostname.success) {
		throw new CliError(`Invalid --http-hostname: ${values["http-hostname"]}`);
	}
	return { kind: "http", port: port.data, hostname: hostname.data?.toLowerCase() };
}

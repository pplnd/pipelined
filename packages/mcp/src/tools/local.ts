import type { McpServer } from "@modelcontextprotocol/server";
import * as z from "zod/v4";
import { analyzeUsage, migrate } from "../analysis.ts";
import type { createCatalog } from "../catalog.ts";
import { checkSnippet } from "../compiler.ts";
import { corePackage, type PackageName, packageNames } from "../snapshot.ts";

type CatalogMetadata = ReturnType<typeof createCatalog>["metadata"];
import type { Workspace } from "../workspace.ts";
import { annotations, type ReplyMetadata, toolReply } from "./reply.ts";

const code = z.string().min(1).max(24_000);
const language = z.enum(["ts", "tsx"]).default("ts");

/**
 * The source-analysis tools are pure functions of the submitted code, so they serve over both
 * transports. `check_snippet` needs the workspace compiler and stays stdio-only.
 */
export function registerAnalysisTools(server: McpServer, metadata: CatalogMetadata): void {
	for (
		const [name, action, description] of [
			["analyze_usage", analyzeUsage, "Inspect TypeScript syntax for known pipelined misuse and composition patterns."],
			["migration", migrate, "Suggest pipelined replacements for supported native TypeScript patterns."],
		] as const
	) {
		server.registerTool(
			name,
			{ description, inputSchema: z.strictObject({ code, language }), annotations },
			({ code: source, language: dialect }) => {
				const result = action(source, dialect);
				return toolReply(metadata, result, Boolean(result.error));
			},
		);
	}
}

export function registerLocalTools(
	server: McpServer,
	workspace: Workspace | undefined,
	metadata: ReplyMetadata,
	getCatalog: (packageName: PackageName) => ReturnType<typeof createCatalog>,
): void {
	let pending = 0;
	server.registerTool("check_snippet", {
		description:
			"Type-check isolated TypeScript source using the configured workspace's installed packages and compiler.",
		inputSchema: z.strictObject({
			code,
			language,
			package: z.enum(packageNames).default(corePackage),
			version: z.string().trim().min(1).max(64).optional(),
			inferExports: z.boolean().default(false),
		}),
		annotations,
	}, async ({ code: source, language: dialect, package: packageName, version, inferExports }, { mcpReq }) => {
		const snapshotField = metadata.snapshotBuiltAt === undefined ? {} : { snapshotBuiltAt: metadata.snapshotBuiltAt };
		const catalog = { ...getCatalog(packageName).metadata, ...snapshotField };
		if (!workspace) {
			return toolReply(catalog, {
				error: { code: "workspace_required", message: "Start the local server with --workspace <directory>." },
			}, true);
		}
		// The startup installation is what this check compiles against, so that is the version it
		// reports. The catalog tools re-resolve instead, because they answer from the bundle.
		const installedVersion = workspace.installed.get(packageName)?.version;
		if (!installedVersion) {
			return toolReply(catalog, {
				error: { code: "package_not_installed", message: "The selected package is unavailable in this workspace." },
			}, true);
		}
		// `version` names the release this answer describes (the installed one the check compiles
		// against), `catalogVersion` names the bundled release, `versionMismatch` flags the drift.
		const context = {
			package: packageName,
			version: installedVersion,
			catalogVersion: catalog.version,
			...snapshotField,
			...(version === undefined && installedVersion !== catalog.version ? { versionMismatch: true } : {}),
		};
		if (version !== undefined && version !== installedVersion) {
			return toolReply(context, {
				error: {
					code: "version_unavailable",
					message: "The requested version differs from the workspace installation.",
					requestedVersion: version,
					availableVersions: [installedVersion],
				},
			}, true);
		}
		if (pending >= 2) {
			return toolReply(context, {
				error: { code: "compiler_busy", message: "Two compiler checks are already in progress in this session." },
			}, true);
		}
		pending += 1;
		try {
			const result = await checkSnippet(workspace, source, dialect, inferExports, mcpReq.signal);
			return toolReply(context, result, Boolean(result.error));
		} finally {
			pending -= 1;
		}
	});
}

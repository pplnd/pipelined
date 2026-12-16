import { McpServer } from "@modelcontextprotocol/server";
import * as z from "zod/v4";
import { capabilities, recommend, type Requirement } from "./capabilities.ts";
import { createCatalog } from "./catalog.ts";
import { corePackage, type PackageName, packageNames, readSnapshotBuiltAt, type Snapshot } from "./snapshot.ts";
import { registerAnalysisTools, registerLocalTools } from "./tools/local.ts";
import { annotations, toolReply } from "./tools/reply.ts";
import { resolveInstallation, type Workspace } from "./workspace.ts";

const term = z.string().trim().min(1).max(200);
const versionInput = z.string().trim().min(1).max(64).optional();
// Absent means every bundled package: search results and lookups are tagged with the package
// that served them, so an agent finds React APIs without knowing the catalog is split.
const packageInput = z.enum(packageNames).optional();
const requirementNames = Object.keys(capabilities) as Requirement[];
const requirementInput = z.enum(requirementNames);
type Catalog = ReturnType<typeof createCatalog>;
type Reply = ReturnType<typeof toolReply>;

/** Merges the recommendations of every consulted package, tagging each with the package that served it. */
export function mergedRecommendations(
	requirements: readonly Requirement[],
	catalogs: readonly Catalog[],
	packageName: PackageName | undefined,
) {
	const decisions = new Set<string>();
	let otherPackages: ReadonlyArray<{ requirement: Requirement; package: PackageName; }> = [];
	const recommendations = catalogs.flatMap((catalog) => {
		const result = recommend(requirements, catalog.metadata.package);
		for (const decision of result.decisions) {
			decisions.add(decision);
		}
		for (const other of result.otherPackages) {
			otherPackages = [...otherPackages, other];
		}
		return result.recommendations.map((entry) => ({
			...entry,
			package: catalog.metadata.package,
			exampleIds: [...new Set(entry.symbols.flatMap((symbol) => catalog.getApi(symbol)?.exampleIds ?? []))],
			source: catalog.getGuide(entry.guide)?.source,
		}));
	});
	// Every package was consulted when none was named, so nothing is left to point at. A
	// version filter can reduce the consulted set, in which case the remaining package is
	// still a real pointer.
	if (packageName === undefined && catalogs.length === packageNames.length) {
		otherPackages = [];
	}
	return { decisions: [...decisions], otherPackages, recommendations };
}

export function createServerFactory(
	snapshot: Snapshot,
	serverVersion: string,
	mode: { readonly kind: "stdio"; readonly workspace?: Workspace; } | { readonly kind: "http"; },
) {
	const catalogs = new Map(snapshot.packages.map((entry) => [entry.package, createCatalog(entry)]));
	const workspace = mode.kind === "stdio" ? mode.workspace : undefined;
	const builtAt = readSnapshotBuiltAt(snapshot);
	const snapshotField = builtAt === undefined ? {} : { snapshotBuiltAt: builtAt };

	function getCatalog(packageName: PackageName): Catalog {
		const catalog = catalogs.get(packageName);
		if (!catalog) {
			throw new Error(`Missing generated catalog for ${packageName}`);
		}
		return catalog;
	}

	function metadataFor(catalog: Catalog, implicit: boolean) {
		const installedVersion = workspace === undefined
			? undefined
			: resolveInstallation(workspace.root, catalog.metadata.package)?.version;
		const versionMismatch = implicit && installedVersion !== undefined && installedVersion !== catalog.metadata.version;
		return {
			...catalog.metadata,
			...snapshotField,
			...(installedVersion ? { installedVersion } : {}),
			...(versionMismatch ? { versionMismatch: true } : {}),
		};
	}

	function lookup(
		packageName: PackageName | undefined,
		version: string | undefined,
		get: (
			consulted: readonly Catalog[],
			primary: Catalog,
			serve: (catalog: Catalog, payload: Record<string, unknown>, isError?: boolean) => Reply,
		) => Reply,
	) {
		if (packageName !== undefined && !catalogs.has(packageName)) {
			getCatalog(packageName);
		}
		const names = packageName ? [packageName] : [...packageNames];
		const implicit = version === undefined;
		const available = names.flatMap((name) => {
			const catalog = catalogs.get(name);
			return catalog === undefined ? [] : [catalog];
		});
		if (!implicit) {
			const matching = available.filter((catalog) => catalog.metadata.version === version);
			if (matching.length === 0) {
				const primary = available[0]!;
				return toolReply(metadataFor(primary, false), {
					error: {
						code: "version_unavailable",
						message: "The requested package version is absent from this bundle.",
						requestedVersion: version,
						availableVersions: [...new Set(available.map((catalog) => catalog.metadata.version))],
					},
				}, true);
			}
			return get(
				matching,
				matching[0]!,
				(catalog, payload, isError) => toolReply(metadataFor(catalog, false), payload, isError),
			);
		}
		return get(
			available,
			available[0]!,
			(catalog, payload, isError) => toolReply(metadataFor(catalog, implicit), payload, isError),
		);
	}

	/** Where an absent ID lives when the caller asked for one package and the catalog is split. */
	function availableElsewhere(
		packageName: PackageName | undefined,
		candidates: readonly Catalog[],
		has: (catalog: Catalog) => boolean,
		version: string | undefined,
	) {
		if (packageName === undefined) {
			return undefined;
		}
		const requested = candidates[0]?.metadata.package;
		return packageNames.find((name) => {
			if (name === requested) {
				return false;
			}
			const catalog = catalogs.get(name);
			if (catalog === undefined) {
				return false;
			}
			if (version !== undefined && catalog.metadata.version !== version) {
				return false;
			}
			return has(catalog);
		});
	}

	return () => {
		const server = new McpServer({ name: "@pplnd/mcp", version: serverVersion });

		server.registerTool(
			"search",
			{
				description: "Find symbols, guides, and checked examples in the bundled pipelined release, across Core and React.",
				inputSchema: z.strictObject({
					query: term.describe("API name or search terms, such as Op.interpret or overlapping requests"),
					limit: z.number().int().min(1).max(30).default(10),
					version: versionInput,
					package: packageInput,
				}),
				annotations,
			},
			({ query, limit, version, package: packageName }) =>
				lookup(
					packageName,
					version,
					(consulted, primary, serve) =>
						serve(primary, {
							results: consulted.flatMap((catalog) => catalog.search(query)).sort((left, right) =>
								right.rank - left.rank || left.id.localeCompare(right.id, "en")
							).slice(0, limit).map(({ rank: _rank, ...result }) => result),
						}),
				),
		);

		server.registerTool("get_api", {
			description:
				"Read the public declarations and exact call signatures of a case-sensitive API symbol from either bundled package.",
			inputSchema: z.strictObject({
				symbol: term.describe("Qualified name from the package export, such as Task.Result.tryCatch or useOp"),
				version: versionInput,
				package: packageInput,
			}),
			annotations,
		}, ({ symbol, version, package: packageName }) =>
			lookup(packageName, version, (consulted, primary, serve) => {
				for (const catalog of consulted) {
					const api = catalog.getApi(symbol);
					if (api) {
						return serve(catalog, { api });
					}
				}
				const availableIn = availableElsewhere(
					packageName,
					consulted,
					(catalog) => catalog.getApi(symbol) !== undefined,
					version,
				);
				return serve(primary, {
					error: {
						code: "symbol_not_found",
						message: "No public symbol has that name.",
						symbol,
						...(availableIn ? { availableIn } : {}),
					},
				}, true);
			}));

		server.registerTool("get_guide", {
			description: "Read a guide or one heading and its subsections from the bundled documentation, in either package.",
			inputSchema: z.strictObject({
				id: term.describe("Guide ID from search, such as guides/op"),
				section: term.describe("Section ID from a guide response, such as core-behavior").optional(),
				version: versionInput,
				package: packageInput,
			}),
			annotations,
		}, ({ id, section, version, package: packageName }) =>
			lookup(packageName, version, (consulted, primary, serve) => {
				for (const catalog of consulted) {
					const guide = catalog.getGuide(id, section);
					if (!guide) {
						continue;
					}
					if (guide.markdown === undefined) {
						return serve(catalog, {
							error: { code: "section_not_found", message: "No section has that ID.", id, section },
							sections: guide.sections,
						}, true);
					}
					return serve(catalog, { guide });
				}
				const availableIn = availableElsewhere(
					packageName,
					consulted,
					(catalog) => catalog.getGuide(id) !== undefined,
					version,
				);
				return serve(primary, {
					error: { code: "guide_not_found", message: "No guide has that ID.", id, ...(availableIn ? { availableIn } : {}) },
				}, true);
			}));

		server.registerTool("get_examples", {
			description: "Read the full TypeScript example checked against the bundled release's declarations.",
			inputSchema: z.strictObject({
				id: term.describe("Example ID from search or get_api, such as examples/request-lifecycle"),
				version: versionInput,
				package: packageInput,
			}),
			annotations,
		}, ({ id, version, package: packageName }) =>
			lookup(packageName, version, (consulted, primary, serve) => {
				for (const catalog of consulted) {
					const example = catalog.getExample(id);
					if (example) {
						return serve(catalog, { examples: [example] });
					}
				}
				const availableIn = availableElsewhere(
					packageName,
					consulted,
					(catalog) => catalog.getExample(id) !== undefined,
					version,
				);
				return serve(primary, {
					error: {
						code: "example_not_found",
						message: "No checked example has that ID.",
						id,
						...(availableIn ? { availableIn } : {}),
					},
				}, true);
			}));

		server.registerTool(
			"recommend",
			{
				description: "Choose a guide-backed workflow for structured requirements and surface behavior choices.",
				inputSchema: z.strictObject({
					requirements: z.array(requirementInput).min(1).max(requirementNames.length).describe(
						`Supported requirement IDs: ${requirementNames.join(", ")}`,
					),
					package: packageInput,
					version: versionInput,
				}),
				annotations,
			},
			({ requirements, package: packageName, version }) =>
				lookup(
					packageName,
					version,
					(consulted, primary, serve) => serve(primary, mergedRecommendations(requirements, consulted, packageName)),
				),
		);

		registerAnalysisTools(server, getCatalog(corePackage).metadata);
		if (mode.kind === "stdio") {
			registerLocalTools(server, workspace, { ...getCatalog(corePackage).metadata, ...snapshotField }, getCatalog);
		}
		return server;
	};
}

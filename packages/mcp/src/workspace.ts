import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { type PackageName, packageNames } from "./snapshot.ts";

const jsxTypePackages = ["react", "@types/react", "react-dom", "@types/react-dom"] as const;
const nodeTypePackage = "@types/node";

interface Manifest {
	readonly name?: string;
	readonly version?: string;
	readonly bin?: Readonly<Record<string, string>>;
}

interface Installation {
	readonly directory: string;
	readonly version: string;
	readonly bin?: Readonly<Record<string, string>>;
}

function readManifest(filename: string): Manifest {
	return JSON.parse(readFileSync(filename, "utf8"));
}

function isMissing(error: unknown): boolean {
	return Boolean(error && typeof error === "object" && "code" in error && error.code === "ENOENT");
}

/**
 * A candidate that cannot be read or parsed is skipped, not fatal: node resolution itself walks
 * past broken packages, and a corrupt manifest anywhere in the search paths must not crash startup.
 */
function readOptionalManifest(filename: string): Manifest | undefined {
	try {
		return readManifest(filename);
	} catch {
		return undefined;
	}
}

function readPackageDirectories(groups: string) {
	try {
		return readdirSync(groups, { withFileTypes: true });
	} catch (error) {
		if (isMissing(error)) {
			return [];
		}
		throw error;
	}
}

function matchManifest(name: string, directory: string): Installation | undefined {
	const manifest = readOptionalManifest(join(directory, "package.json"));
	return manifest?.name === name && manifest.version
		? { directory: realpathSync(directory), version: manifest.version, bin: manifest.bin }
		: undefined;
}

/** The package directories a resolution walks, nearest first: `node_modules` roots and global fallbacks. */
export function searchDirectories(name: string, require: NodeRequire): readonly string[] {
	return require.resolve.paths(name)?.map((searchPath) => join(searchPath, name)) ?? [];
}

/** First directory whose `package.json` names the package with a version. */
export function firstInstallation(name: string, directories: readonly string[]): Installation | undefined {
	for (const directory of directories) {
		const installation = matchManifest(name, directory);
		if (installation) {
			return installation;
		}
	}
	return undefined;
}

/** `packages/*` directories of a workspace root, used when node resolution finds nothing. */
export function workspacePackageDirectories(root: string): readonly string[] {
	return readPackageDirectories(join(root, "packages")).filter((entry) => entry.isDirectory()).map((entry) =>
		join(root, "packages", entry.name)
	);
}

/**
 * `react` and `@types/react` are type targets for the JSX sandbox, and `@types/node` is the ambient
 * type target for server-side snippets, so they stay out of `installed` (version detection and
 * linking). pnpm links them under the package that declares them, so each workspace package's own
 * `node_modules` is searched after node resolution finds nothing.
 */
export function searchLinkedType(name: string, root: string, directories: readonly string[]): Installation | undefined {
	const segments = name.split("/");
	const direct = firstInstallation(name, directories);
	if (direct) {
		return direct;
	}
	for (const directory of workspacePackageDirectories(root)) {
		const installation = firstInstallation(name, [join(directory, "node_modules", ...segments)]);
		if (installation) {
			return installation;
		}
	}
	return undefined;
}

/** Node resolution first, then the workspace's own `packages/` directory. */
export function searchInstalled(name: string, root: string, directories: readonly string[]): Installation | undefined {
	return firstInstallation(name, directories) ?? firstInstallation(name, workspacePackageDirectories(root));
}

/** Keeps only the names that resolved, in the order the callers declared them. */
export function installationEntries<Name>(
	names: readonly Name[],
	search: (name: Name) => Installation | undefined,
): ReadonlyArray<readonly [Name, Installation]> {
	return names.flatMap((name) => {
		const installation = search(name);
		return installation ? [[name, installation] as const] : [];
	});
}

/**
 * The fixture inherits the workspace's diagnostic flags through its own compiler: `--showConfig`
 * resolves the `extends` chain and comments the way the consumer's build does. Module settings,
 * path aliases, and plugin transformers are not inherited, because the fixture resolves the
 * installed packages itself.
 */
export function showCompilerOptions(
	root: string,
	compiler: Installation,
): Readonly<Record<string, unknown>> | undefined {
	const config = join(root, "tsconfig.json");
	if (!existsSync(config)) {
		return undefined;
	}
	const tsc = join(compiler.directory, compiler.bin?.tsc ?? "bin/tsc");
	try {
		const result = spawnSync(process.execPath, [tsc, "--showConfig", "-p", config], {
			encoding: "utf8",
			maxBuffer: 1024 * 1024,
			timeout: 10_000,
		});
		if (result.status !== 0 || !result.stdout) {
			return undefined;
		}
		const parsed: unknown = JSON.parse(result.stdout);
		const options = parsed !== null && typeof parsed === "object" && !Array.isArray(parsed) && "compilerOptions" in parsed
			? (parsed as { readonly compilerOptions?: unknown; }).compilerOptions
			: undefined;
		return options !== null && typeof options === "object" && !Array.isArray(options)
			? options as Readonly<Record<string, unknown>>
			: undefined;
	} catch {
		return undefined;
	}
}

export function resolveWorkspace(workspaceDirectory: string) {
	const root = realpathSync(resolve(workspaceDirectory));
	const require = createRequire(join(root, "package.json"));
	const directories = (name: string) => searchDirectories(name, require);

	const compiler = searchInstalled("typescript", root, directories("typescript"));
	return {
		root,
		installed: new Map(installationEntries(packageNames, (name) => searchInstalled(name, root, directories(name)))),
		types: new Map(
			installationEntries(jsxTypePackages, (name) => searchLinkedType(name, root, directories(name))).map((
				[name, installation],
			) => [name, installation.directory] as const),
		),
		nodeTypes: searchLinkedType(nodeTypePackage, root, directories(nodeTypePackage))?.directory,
		compiler,
		tsconfig: compiler === undefined ? undefined : showCompilerOptions(root, compiler),
	};
}

export type Workspace = ReturnType<typeof resolveWorkspace>;

/**
 * Resolves a package again, at call time.
 *
 * `installed` is captured once, at startup, so a long-lived server would keep reporting the
 * release it saw then and a release landing while it runs would stay invisible. Re-resolving also
 * follows a moved package link, which reading the startup directory's manifest would not.
 */
export function resolveInstallation(root: string, name: PackageName): Installation | undefined {
	const require = createRequire(join(root, "package.json"));
	return searchInstalled(name, root, searchDirectories(name, require));
}

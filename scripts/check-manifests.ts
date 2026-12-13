import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

/**
 * Verifies the workspace manifests agree with each other.
 *
 * dprint orders the keys of every `package.json` and alphabetizes its dependency sections. This
 * check covers what formatting cannot see: versions that must match across manifests, exact pins,
 * the `private` flag, and the metadata a published package needs. A dependency listed in the
 * `catalog` of `pnpm-workspace.yaml` must be referenced as `catalog:` in every manifest that
 * declares it, and every catalog entry must be an exact pin.
 */

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PREFIX = "[check-manifests]";

type DependencyMap = Readonly<Record<string, string>>;
type Section = "dependencies" | "devDependencies" | "optionalDependencies" | "peerDependencies";

interface Manifest {
	readonly name: string;
	readonly private?: boolean;
	readonly version?: string;
	readonly description?: string;
	readonly license?: string;
	readonly author?: string;
	readonly engines?: { readonly node?: string; };
	readonly repository?: { readonly url?: string; readonly directory?: string; };
	readonly dependencies?: DependencyMap;
	readonly devDependencies?: DependencyMap;
	readonly peerDependencies?: DependencyMap;
	readonly optionalDependencies?: DependencyMap;
}

/** Sections that must pin an exact version. A peer range states compatibility instead of an install. */
const PINNED_SECTIONS: readonly Section[] = ["dependencies", "devDependencies", "optionalDependencies"];
const SECTIONS: readonly Section[] = [...PINNED_SECTIONS, "peerDependencies"];

/** An exact version, an npm alias of one, the one workspace range the repository uses, or `catalog:`. */
const EXACT_SPEC =
	/^(?:\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?|npm:[^@]+@\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?|workspace:\^|catalog:)$/u;

/**
 * A dependency one package may pin differently from the rest. `@pplnd/docs` pins TypeScript for
 * TypeDoc, which trails the compiler the packages build with.
 */
const ALLOWED_DIVERGENCE = new Set(["@pplnd/docs:typescript"]);

const readManifest = (file: string): Manifest => JSON.parse(fs.readFileSync(path.join(ROOT, file), "utf8")) as Manifest;

/** Every workspace directory that holds a manifest, resolved from the `packages:` list. */
const listWorkspaceDirectories = (): string[] => {
	const workspace = fs.readFileSync(path.join(ROOT, "pnpm-workspace.yaml"), "utf8");
	const entries = /^packages:\n(?<entries>(?:[ \t]+-[ \t]+["']?[^"'\n]+["']?[ \t]*\n?)+)/mu.exec(workspace)?.groups
		?.entries;
	if (entries === undefined) {
		throw new Error(`${PREFIX} pnpm-workspace.yaml has no packages list.`);
	}
	const directories: string[] = [];
	for (const entry of entries.split("\n")) {
		const pattern = /^[ \t]+-[ \t]+["']?(?<pattern>[^"'\s]+)["']?[ \t]*$/u.exec(entry)?.groups?.pattern;
		if (pattern === undefined) {
			continue;
		}
		const [base, wildcard] = pattern.split("/");
		if (wildcard === "*") {
			for (const item of fs.readdirSync(path.join(ROOT, base ?? ""), { withFileTypes: true })) {
				if (item.isDirectory() && fs.existsSync(path.join(ROOT, base ?? "", item.name, "package.json"))) {
					directories.push(`${base}/${item.name}`);
				}
			}
		} else {
			directories.push(pattern);
		}
	}
	return directories.sort();
};

/** Dependency name, to the exact version the default `catalog` in `pnpm-workspace.yaml` pins it to. */
const readCatalog = (): Map<string, string> => {
	const workspace = fs.readFileSync(path.join(ROOT, "pnpm-workspace.yaml"), "utf8");
	const block = /^catalog:\n(?<entries>(?:[ \t]{2,}\S.*\n?)+)/mu.exec(workspace)?.groups?.entries;
	const map = new Map<string, string>();
	if (block === undefined) {
		return map;
	}
	for (const line of block.split("\n")) {
		const match = /^[ \t]{2,}(?<name>"(?<quoted>[^"]+)"|[^:\s]+):[ \t]+"(?<spec>[^"]+)"/u.exec(line)?.groups;
		if (match !== undefined) {
			map.set(match.quoted ?? match.name, match.spec);
		}
	}
	return map;
};

const catalog = readCatalog();
const problems: string[] = [];
/** Dependency name, to the spec each manifest declares for it. */
const specs = new Map<string, Map<string, string>>();

const flag = (target: string, message: string): void => {
	problems.push(`${target}: ${message}`);
};

const checkManifest = (directory: string, root: Manifest): void => {
	const manifest = readManifest(directory === "" ? "package.json" : `${directory}/package.json`);
	const publishable = directory.startsWith("packages/");
	const label = manifest.name ?? directory;

	if (publishable && manifest.private === true) {
		flag(label, "a package under packages/ is published, so it must not be private");
	}
	if (!publishable && manifest.private !== true) {
		flag(label, "is never published, so it must be private");
	}
	if (publishable) {
		const required = ["version", "description", "author"] as const;
		const missing: string[] = required.filter((field) => manifest[field] === undefined);
		if (manifest.engines?.node === undefined) {
			missing.push("engines.node");
		}
		if (missing.length > 0) {
			flag(label, `a published package is missing ${missing.join(", ")}`);
		}
		if (manifest.license !== root.license) {
			flag(
				label,
				`license is ${JSON.stringify(manifest.license)}; the root manifest says ${JSON.stringify(root.license)}`,
			);
		}
		if (manifest.repository?.url !== root.repository?.url) {
			flag(label, "repository.url differs from the root manifest");
		}
		if (manifest.repository?.directory !== directory) {
			flag(
				label,
				`repository.directory is ${JSON.stringify(manifest.repository?.directory)}; the package lives in ${directory}`,
			);
		}
	}

	for (const section of SECTIONS) {
		for (const [name, spec] of Object.entries(manifest[section] ?? {})) {
			if (PINNED_SECTIONS.includes(section) && !EXACT_SPEC.test(spec)) {
				flag(label, `${section}.${name} is "${spec}"; expected an exact version`);
			}
			if (catalog.has(name) && spec !== "catalog:" && !ALLOWED_DIVERGENCE.has(`${label}:${name}`)) {
				flag(label, `${section}.${name} is "${spec}"; the catalog pins it, so it must be "catalog:"`);
			}
			if (spec.startsWith("workspace:") && spec !== "workspace:^") {
				flag(label, `${section}.${name} is "${spec}"; the repository uses workspace:^`);
			}
			const owners = specs.get(name) ?? new Map<string, string>();
			owners.set(label, spec);
			specs.set(name, owners);
		}
	}
};

const root = readManifest("package.json");
const directories = listWorkspaceDirectories();
checkManifest("", root);
for (const directory of directories) {
	checkManifest(directory, root);
}

for (const [name, owners] of specs) {
	if (new Set(owners.values()).size < 2) {
		continue;
	}
	const strict = [...owners].filter(([owner]) => !ALLOWED_DIVERGENCE.has(`${owner}:${name}`));
	if (new Set(strict.map(([, spec]) => spec)).size > 1) {
		const declared = [...owners].map(([owner, spec]) => `${spec} in ${owner}`).join(", ");
		flag(name, `is declared as ${declared}`);
	}
}

for (const [name, spec] of catalog) {
	if (!EXACT_SPEC.test(spec)) {
		flag("pnpm-workspace.yaml", `catalog.${name} is "${spec}"; expected an exact version`);
	}
}

if (problems.length > 0) {
	for (const problem of problems) {
		process.stderr.write(`${PREFIX} ${problem}\n`);
	}
	process.exitCode = 1;
} else {
	process.stdout.write(`${PREFIX} ${directories.length + 1} manifests consistent\n`);
}

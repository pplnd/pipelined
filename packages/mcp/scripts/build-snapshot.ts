import { execFileSync } from "node:child_process";
import { mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";
import { DOC_FIXTURES, verifyDocFixtures } from "../../../scripts/check-doc-fixtures.ts";
import { GUIDE_MANIFEST, resolveGuideModules } from "../../../scripts/docs-manifest.ts";
import { capabilities } from "../src/capabilities.ts";
import { corePackage, type Guide, type GuideSection, type PackageSnapshot, type Snapshot } from "../src/snapshot.ts";
import { indexApi, referencedSymbols } from "./index-api.ts";

const root = fileURLToPath(new URL("../../../", import.meta.url));
const docsRoot = "docs/src/content/docs/";
const coreRoot = join(root, "packages/core");
const reactRoot = join(root, "packages/react");

function packageManifest(
	directory: string,
): {
	readonly version: string;
	readonly exports: {
		readonly ".": { readonly import: { readonly types: string; }; readonly require: { readonly types: string; }; };
	};
} {
	return JSON.parse(readFileSync(join(directory, "package.json"), "utf8"));
}

function guideSections(markdown: string): readonly GuideSection[] {
	const headings: Array<{ id: string; title: string; start: number; level: number; }> = [];
	const used = new Set<string>();
	let fence: string | undefined;
	let offset = 0;
	for (const line of markdown.split("\n")) {
		const start = offset;
		offset += line.length + 1;
		const marker = /^ {0,3}(?<delimiter>\x60{3,}|~{3,})(?<info>.*)$/u.exec(line)?.groups;
		if (marker?.delimiter) {
			if (!fence) {
				fence = marker.delimiter;
			} else if (marker.delimiter.startsWith(fence) && !marker.info?.trim()) {
				fence = undefined;
			}
			continue;
		}
		if (fence) {
			continue;
		}
		const heading = /^ {0,3}(?<prefix>#{1,6})\s+(?<title>.+?)\s*$/u.exec(line)?.groups;
		if (!heading?.prefix || !heading.title) {
			continue;
		}
		const title = heading.title.replace(/\s+#+$/u, "");
		const slug = title.toLowerCase().replace(/[^\p{L}\p{N}\s-]/gu, "").trim().replace(/\s+/gu, "-");
		let id = slug;
		for (let suffix = 2; used.has(id); suffix += 1) {
			id = `${slug}-${suffix}`;
		}
		used.add(id);
		headings.push({ title, id, start, level: heading.prefix.length });
	}
	return headings.map(({ id, title, start, level }, index) => ({
		id,
		title,
		start,
		end: headings.slice(index + 1).find((next) => next.level <= level)?.start ?? markdown.length,
	}));
}

function readGuide(path: string): Guide {
	const file = readFileSync(join(root, path), "utf8").replace(/\r\n/gu, "\n");
	const header = /^---\n(?<yaml>[\s\S]*?)\n---\n/u.exec(file);
	const frontmatter = header?.groups?.yaml;
	if (!header || !frontmatter) {
		throw new Error(`Missing frontmatter in ${path}`);
	}
	const metadata: unknown = parse(frontmatter);
	if (
		!metadata || typeof metadata !== "object" || !("title" in metadata) || typeof metadata.title !== "string"
		|| !("description" in metadata) || typeof metadata.description !== "string"
	) {
		throw new Error(`Missing guide title or description in ${path}`);
	}
	const markdown = file.slice(header[0].length).trim();
	const id = path.slice(docsRoot.length).replace(/\.mdx?$/u, "");
	return {
		id,
		title: metadata.title,
		description: metadata.description,
		markdown,
		sections: guideSections(markdown),
		source: { path, url: `https://pplnd.dev/${id}/` },
	};
}

function indexPackage(directory: string) {
	const manifest = packageManifest(directory);
	const esm = join(directory, manifest.exports["."].import.types);
	const commonJs = join(directory, manifest.exports["."].require.types);
	const esmApi = indexApi(esm, root);
	if (!readFileSync(esm).equals(readFileSync(commonJs))) {
		const commonJsApi = indexApi(commonJs, root);
		const surface = (entries: typeof esmApi) => entries.map(({ source: _source, ...entry }) => entry);
		if (JSON.stringify(surface(esmApi)) !== JSON.stringify(surface(commonJsApi))) {
			throw new Error(`ESM and CommonJS declarations differ for ${directory}.`);
		}
	}

	// Read comments missing from bundled declarations without changing their signatures.
	const sourceDirectory = join(directory, "src");
	const sourceApi = indexApi(join(sourceDirectory, "index.ts"), root, sourceDirectory);
	const sourceByName = new Map(sourceApi.map((entry) => [entry.symbol, entry]));
	const api = esmApi.map((entry) => {
		const source = sourceByName.get(entry.symbol);
		return !entry.documentation && source?.documentation
			? { ...entry, documentation: source.documentation, documentationSource: source.source }
			: entry;
	});
	return { version: manifest.version, api, esm };
}

const core = indexPackage(coreRoot);
const react = indexPackage(reactRoot);
verifyDocFixtures(root, core.esm);
const fixtureGuides = new Map(DOC_FIXTURES.map(({ docs }) => [docs, readGuide(docs)]));
// The React hook guides and their compiled fixtures belong to the `@pplnd/react` catalog, not to
// `@pplnd/core`: a guide id must name exactly one thing across packages.
const reactGuideNames = new Set(
	Object.keys(GUIDE_MANIFEST).filter((name) => name === "react-bindings.md" || name.startsWith("use-")),
);
const isReactGuide = (docsPath: string): boolean => reactGuideNames.has(basename(docsPath));
const basics = `${docsRoot}basics/`;
const guides = [
	...Object.entries(GUIDE_MANIFEST).filter(([name, entry]) =>
		resolveGuideModules(entry).length > 0 || name === "nonempty.md"
	).map(([name]) => readGuide(`${docsRoot}guides/${name}`)),
	...readdirSync(join(root, basics)).filter((name) => /\.mdx?$/u.test(name)).sort().map((name) => {
		const path = basics + name;
		return fixtureGuides.get(path) ?? readGuide(path);
	}),
	...[...fixtureGuides.values()].filter((guide) =>
		!guide.source.path.startsWith(basics) && !isReactGuide(guide.source.path)
	),
];
const publicSymbols = new Set(core.api.map(({ symbol }) => symbol));
const examples = DOC_FIXTURES.filter(({ docs }) => !isReactGuide(docs)).map(({ fixture, docs }) => {
	const guide = fixtureGuides.get(docs);
	if (!guide) {
		throw new Error(`Missing recipe guide for ${fixture}`);
	}
	const path = `scripts/doc-fixtures/${fixture}`;
	const code = readFileSync(join(root, path), "utf8");
	const symbols = [...referencedSymbols(code, fixture, corePackage)].filter((symbol) => publicSymbols.has(symbol))
		.sort();
	return {
		id: `examples/${basename(fixture, ".ts")}`,
		title: guide.title,
		description: guide.description,
		code,
		symbols,
		guideId: guide.id,
		source: { path },
	};
});

const reactGuides = [...reactGuideNames].map((name) => readGuide(`${docsRoot}guides/${name}`));
const reactExample = "packages/mcp/examples/customer-search.ts";
execFileSync(process.execPath, [
	join(root, "node_modules/typescript/bin/tsc"),
	"--noEmit",
	"--ignoreConfig",
	"--strict",
	"--skipLibCheck",
	"--module",
	"NodeNext",
	"--target",
	"ES2022",
	join(root, reactExample),
], { cwd: root, stdio: ["ignore", "inherit", "inherit"] });
const reactExampleCode = readFileSync(join(root, reactExample), "utf8");
const reactPackage = "@pplnd/react";
const reactPublicSymbols = new Set(react.api.map(({ symbol }) => symbol));
const reactExampleSymbols = [...referencedSymbols(reactExampleCode, reactExample, reactPackage)].sort();
const unknownSymbols = reactExampleSymbols.filter((symbol) => !reactPublicSymbols.has(symbol));
if (unknownSymbols.length > 0) {
	throw new Error(`React example references non-public symbols: ${unknownSymbols.join(", ")}.`);
}
const reactExamples = [{
	id: "examples/customer-search",
	title: "Bind a customer search manager to React",
	description: "Subscribe to a restartable search manager that is owned outside the component.",
	guideId: "guides/use-op",
	source: { path: reactExample },
	code: reactExampleCode,
	symbols: reactExampleSymbols,
}];

const packages: readonly PackageSnapshot[] = [
	{ package: corePackage, version: core.version, api: core.api, guides, examples },
	{ package: reactPackage, version: react.version, api: react.api, guides: reactGuides, examples: reactExamples },
];
// Cross-package lookups assume an ID names exactly one thing: a duplicate symbol or guide would
// make "absent means every package" ambiguous, so the build refuses it outright.
const catalogOwners = new Map<string, string>();
for (const item of packages) {
	for (const [kind, records] of [["api", item.api], ["guide", item.guides], ["example", item.examples]] as const) {
		for (const record of records) {
			const id = "symbol" in record ? record.symbol : record.id;
			const key = `${kind}:${id}`;
			const owner = catalogOwners.get(key);
			if (owner && owner !== item.package) {
				throw new Error(`Catalog ${kind} id "${id}" exists in both ${owner} and ${item.package}.`);
			}
			catalogOwners.set(key, item.package);
		}
	}
}
for (const item of packages) {
	const entries = new Set(item.api.map(({ symbol }) => symbol));
	const ids = new Set(item.guides.map(({ id }) => id));
	for (const [requirement, capability] of Object.entries(capabilities)) {
		if (
			capability.package === item.package
			&& (!ids.has(capability.guide) || !capability.symbols.every((symbol) => entries.has(symbol)))
		) {
			throw new Error(`Unknown guide or public symbol for recommendation ${requirement}.`);
		}
	}
	for (const record of [...item.api, ...item.guides, ...item.examples]) {
		if (Buffer.byteLength(JSON.stringify(record)) > 64 * 1024) {
			throw new Error(`Catalog entry exceeds 64 KiB: ${"id" in record ? record.id : record.symbol}`);
		}
	}
}
const snapshot: Snapshot = { snapshotBuiltAt: new Date().toISOString(), packages };
const dist = fileURLToPath(new URL("../dist/", import.meta.url));
mkdirSync(dist, { recursive: true });
const pathname = join(dist, "snapshot.json");
const temporaryPath = `${pathname}.${process.pid}`;
writeFileSync(temporaryPath, `${JSON.stringify(snapshot)}\n`);
renameSync(temporaryPath, pathname);
for (const item of packages) {
	console.log(
		`${item.package} ${item.version}: ${item.api.length} API entries, ${item.guides.length} guides, ${item.examples.length} checked examples.`,
	);
}

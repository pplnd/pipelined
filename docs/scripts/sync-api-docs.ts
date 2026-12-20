import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

const DOCS_PKG_ROOT = path.resolve(import.meta.dirname, "..");
const STAGE_ROOT = path.join(DOCS_PKG_ROOT, ".astro/typedoc-stage");
const API_ROOT = path.join(DOCS_PKG_ROOT, "src/content/docs/api");
const TYPEDOC_JSON = path.join(DOCS_PKG_ROOT, "public/typedoc.json");
const require = createRequire(import.meta.url);
const TYPEDOC_BIN = path.join(path.dirname(require.resolve("typedoc/package.json")), "bin/typedoc");

const FRONTMATTER_RE = /^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/u;

function collectFiles(dir: string, out: string[] = []): string[] {
	if (!fs.existsSync(dir)) {
		return out;
	}
	for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
		const full = path.join(dir, entry.name);
		if (entry.isDirectory()) {
			collectFiles(full, out);
		} else {
			out.push(full);
		}
	}
	return out;
}

function rewriteLinks(content: string, fromDir: string, apiBaseRoot: string): string {
	return content.replace(/\]\((?<raw>[^)\s]+)\)/gu, (full: string, raw: string) => {
		if (/^(?:[a-z][a-z0-9+.-]*:|\/\/|#|\/)/iu.test(raw)) {
			return full;
		}
		const hashIdx = raw.indexOf("#");
		const queryIdx = raw.indexOf("?");
		const splitIdx = hashIdx === -1 ? queryIdx : queryIdx === -1 ? hashIdx : Math.min(hashIdx, queryIdx);
		const cleanPath = splitIdx === -1 ? raw : raw.slice(0, splitIdx);
		const suffix = splitIdx === -1 ? "" : raw.slice(splitIdx);
		if (!/\.(?:md|mdx)$/iu.test(cleanPath)) {
			return full;
		}

		const absTarget = path.resolve(fromDir, cleanPath);
		const rel = path.relative(apiBaseRoot, absTarget).split(path.sep).join("/");
		if (!rel || rel.startsWith("..")) {
			return full;
		}

		const slug = rel.replace(/\.(?:md|mdx)$/iu, "").replace(/(?:^|\/)index$/iu, "").replace(/\/$/u, "").toLowerCase();
		return `](${slug ? `/api/${slug}/` : "/api/"}${suffix})`;
	});
}

function rewriteTreeLinks(rootDir: string): void {
	for (const file of collectFiles(rootDir)) {
		if (!/\.mdx?$/iu.test(file)) {
			continue;
		}
		const original = fs.readFileSync(file, "utf8");
		const updated = rewriteLinks(original, path.dirname(file), rootDir);
		if (updated !== original) {
			fs.writeFileSync(file, updated, "utf8");
		}
	}
}

function pruneEmptyDirs(dir: string): boolean {
	if (!fs.existsSync(dir)) {
		return true;
	}
	let empty = true;
	for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
		const full = path.join(dir, entry.name);
		if (entry.isDirectory()) {
			if (!pruneEmptyDirs(full)) {
				empty = false;
			} else {
				fs.rmdirSync(full);
			}
		} else {
			empty = false;
		}
	}
	return empty;
}

function syncStageToApi(): void {
	fs.mkdirSync(API_ROOT, { recursive: true });
	const stagedFiles = collectFiles(STAGE_ROOT);
	const expectedRel = new Set<string>();

	for (const srcFile of stagedFiles) {
		const rel = path.relative(STAGE_ROOT, srcFile);
		expectedRel.add(rel);
		const destFile = path.join(API_ROOT, rel);
		const content = fs.readFileSync(srcFile, "utf8");
		if (fs.existsSync(destFile) && fs.readFileSync(destFile, "utf8") === content) {
			continue;
		}
		fs.mkdirSync(path.dirname(destFile), { recursive: true });
		fs.writeFileSync(destFile, content, "utf8");
	}

	for (const existingFile of collectFiles(API_ROOT)) {
		const rel = path.relative(API_ROOT, existingFile);
		if (!expectedRel.has(rel)) {
			fs.rmSync(existingFile, { force: true });
		}
	}
	for (const entry of fs.readdirSync(API_ROOT, { withFileTypes: true })) {
		if (entry.isDirectory()) {
			const full = path.join(API_ROOT, entry.name);
			if (pruneEmptyDirs(full)) {
				fs.rmdirSync(full);
			}
		}
	}
}

function ensureApiIndex(rootDir: string): void {
	const readme = path.join(rootDir, "README.md");
	const index = path.join(rootDir, "index.md");
	if (!fs.existsSync(readme)) {
		return;
	}
	const content = fs.readFileSync(readme, "utf8");
	if (!fs.existsSync(index) || fs.readFileSync(index, "utf8") !== content) {
		fs.writeFileSync(index, content, "utf8");
	}
	fs.rmSync(readme, { force: true });
}

function deriveApiTitle(rel: string): string {
	if (rel === "index.md") {
		return "API Reference";
	}
	const fnMatch = rel.match(/^functions\/(?<name>[^/]+)\.md$/u);
	if (fnMatch) {
		return `${fnMatch.groups!.name}()`;
	}
	const typeAliasMatch = rel.match(/^type-aliases\/(?<name>[^/]+)\.md$/u);
	if (typeAliasMatch) {
		return `type ${typeAliasMatch.groups!.name}`;
	}
	const variableMatch = rel.match(/^variables\/(?<name>[^/]+)\.md$/u);
	if (variableMatch) {
		return `${variableMatch.groups!.name} module`;
	}
	const namespaceMatch = rel.match(/^core\/namespaces\/(?<ns>[^/]+)\/README\.md$/u);
	if (namespaceMatch) {
		return `${namespaceMatch.groups!.ns} namespace`;
	}
	const namespaceTypeAliasMatch = rel.match(/^core\/namespaces\/(?<ns>[^/]+)\/type-aliases\/(?<name>[^/]+)\.md$/u);
	if (namespaceTypeAliasMatch) {
		return `${namespaceTypeAliasMatch.groups!.ns}.${namespaceTypeAliasMatch.groups!.name}`;
	}
	const segments = rel.replace(/\.md$/u, "").split("/").filter((segment) =>
		segment && !/^(?:index|readme)$/iu.test(segment)
	);
	const tail = segments.slice(-2);
	return tail.length > 0 ? tail.join(".") : "API Reference";
}

function flattenSummary(line: string): string {
	return line.replace(/\[(?<label>[^\]]+)\]\([^)]+\)/gu, "$<label>").replace(/`/gu, "").replace(
		/\\(?<escaped>[<>|[\]])/gu,
		"$<escaped>",
	);
}

function firstSummaryAfterDefinedIn(lines: readonly string[]): string {
	const definedIdx = lines.findIndex((line) => /^Defined in:/u.test(line));
	if (definedIdx === -1) {
		return "";
	}
	for (let i = definedIdx + 1; i < lines.length; i++) {
		const trimmed = lines[i]!.trim();
		if (!trimmed) {
			continue;
		}
		if (trimmed.startsWith("#") || trimmed.startsWith(">") || trimmed.startsWith("```")) {
			return "";
		}
		return flattenSummary(trimmed);
	}
	return "";
}

function yamlString(value: string): string {
	const singleLine = value.replace(/\r?\n/gu, " ");
	return `"${singleLine.replaceAll("\\", "\\\\").replaceAll('"', '\\"')}"`;
}

function stripFrontmatter(content: string): string {
	const match = FRONTMATTER_RE.exec(content);
	return match ? content.slice(match[0].length) : content;
}

const FENCE_LINE = /^\s*(?:>\s*)*(?:```|~~~)/u;
const HEADING_LINE = /^(?<hashes>#{1,6})(?<rest>\s.*)$/u;

// The layout renders the page title as the single `<h1>`, so a generated body
// that opens with `###` produces an h1 -> h3 jump. Close every gap by capping a
// heading at one level below the previous one. Heading text is untouched, so
// the rendered anchors — and the search-index fragments derived from them —
// stay identical.
function normalizeHeadingLevels(body: string): string {
	let previous = 1;
	let insideFence = false;
	return body.split("\n").map((line) => {
		if (FENCE_LINE.test(line)) {
			insideFence = !insideFence;
			return line;
		}
		if (insideFence) {
			return line;
		}
		const match = HEADING_LINE.exec(line);
		if (!match) {
			return line;
		}
		const level = match.groups!.hashes!.length;
		const capped = Math.min(level, previous + 1);
		previous = capped;
		return capped === level ? line : `${"#".repeat(capped)}${match.groups!.rest}`;
	}).join("\n");
}

const API_ROOT_DESCRIPTION =
	"Generated TypeDoc reference for @pplnd/core: modules, functions, type aliases, and namespaces.";

function injectApiFrontmatter(rootDir: string): void {
	if (!fs.existsSync(rootDir)) {
		return;
	}
	for (const file of collectFiles(rootDir)) {
		if (!/\.md$/u.test(file)) {
			continue;
		}
		const rel = path.relative(rootDir, file).split(path.sep).join("/");
		const original = fs.readFileSync(file, "utf8");
		const body = normalizeHeadingLevels(stripFrontmatter(original));
		const lines = body.split(/\r?\n/u);
		const title = deriveApiTitle(rel);
		const description = rel === "index.md"
			? API_ROOT_DESCRIPTION
			: firstSummaryAfterDefinedIn(lines) || `TypeDoc reference for ${title} in @pplnd/core.`;
		const frontmatter = `---\ntitle: ${yamlString(title)}\ndescription: ${yamlString(description)}\n---\n`;
		const updated = `${frontmatter}${body}`;
		if (updated !== original) {
			fs.writeFileSync(file, updated, "utf8");
		}
	}
}

function minifyTypedocJson(): void {
	if (!fs.existsSync(TYPEDOC_JSON)) {
		return;
	}
	const original = fs.readFileSync(TYPEDOC_JSON, "utf8");
	const minified = JSON.stringify(JSON.parse(original));
	if (minified !== original) {
		fs.writeFileSync(TYPEDOC_JSON, minified, "utf8");
	}
}

const ifMissing = process.argv.includes("--if-missing");
if (ifMissing && fs.existsSync(path.join(API_ROOT, "index.md"))) {
	rewriteTreeLinks(API_ROOT);
	ensureApiIndex(API_ROOT);
	injectApiFrontmatter(API_ROOT);
	minifyTypedocJson();
} else {
	fs.rmSync(STAGE_ROOT, { recursive: true, force: true });
	execFileSync(process.execPath, [TYPEDOC_BIN, "--options", "typedoc.api.json"], {
		cwd: DOCS_PKG_ROOT,
		stdio: "inherit",
	});
	rewriteTreeLinks(STAGE_ROOT);
	ensureApiIndex(STAGE_ROOT);
	syncStageToApi();
	injectApiFrontmatter(API_ROOT);
	minifyTypedocJson();
	fs.rmSync(STAGE_ROOT, { recursive: true, force: true });
}

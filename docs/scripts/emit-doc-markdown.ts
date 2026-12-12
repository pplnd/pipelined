// Emits the markdown counterparts of every content-collection page into
// docs/dist: `guides/result.md` next to `guides/result/index.html`. The
// sources are the authored markdown itself — frontmatter lifted into a real
// `#` heading, MDX components converted to their markdown equivalents — not
// HTML scraped back into text, so agents receive the same deterministic
// markdown the site was built from. pplnd#30 (option C).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { MODULE_BUNDLE_SIZES } from "../src/data/bundle-sizes.ts";
import { EXPORT_DOMAINS } from "../src/data/export-domains.ts";

const docsRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const contentRoot = path.join(docsRoot, "src/content/docs");
const distRoot = path.join(docsRoot, "dist");

if (!fs.existsSync(distRoot)) {
	console.error("docs/dist is missing; run the Astro build before emitting markdown.");
	process.exit(1);
}

function collectSources(directory: string, files: string[] = []): string[] {
	for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
		const full = path.join(directory, entry.name);
		if (entry.isDirectory()) {
			collectSources(full, files);
		} else if (/\.mdx?$/u.test(entry.name)) {
			files.push(full);
		}
	}
	return files;
}

interface Frontmatter {
	readonly title: string;
	readonly description: string;
}

// YAML frontmatter carries the page title and description the layout renders
// outside the body; lift both back into the markdown so the emitted document
// identifies itself.
function parseFrontmatter(text: string): Frontmatter {
	const block = text.match(/^---\r?\n(?<block>[\s\S]*?)\r?\n---\r?\n/u)?.groups?.block ?? "";
	const value = (key: string): string =>
		block.match(new RegExp(`^${key}:\\s*(?<value>.+)$`, "mu"))?.groups?.value?.trim() ?? "";
	return { title: value("title"), description: value("description") };
}

// The layout derives headings for typedoc-generated pages that carry no
// frontmatter title; mirror its fallback exactly so the markdown H1 matches
// the rendered page.
function derivedTitle(source: string): string {
	const id = path.relative(contentRoot, source).replace(/\.(?:md|mdx)$/iu, "").toLowerCase();
	if (id === "api" || id === "api/readme") {
		return "API Reference";
	}
	const base = path.basename(source).replace(/\.(?:md|mdx)$/iu, "").toLowerCase();
	if (base === "readme" || base === "index") {
		return path.basename(path.dirname(source)).toLowerCase();
	}
	return base;
}

const ASIDE_LABELS: Record<string, string> = { note: "Note", tip: "Tip", caution: "Caution", danger: "Warning" };
type ReplaceGroups = Record<string, string | undefined>;

// MDX components have no meaning outside the Astro build. Convert the few
// content-facing ones to their markdown equivalents instead of leaving raw
// tags for agents to trip over.
function convertComponents(text: string): string {
	text = text.replace(
		/<Aside\b(?<attributes>[^>]*)>(?<body>[\s\S]*?)<\/Aside>\n?/gu,
		(match: string, groups: ReplaceGroups) => {
			const { attributes = "", body = "" } = groups;
			const type = attributes.match(/\btype="(?<type>[^"]+)"/u)?.groups?.type ?? "note";
			const title = attributes.match(/\btitle="(?<title>[^"]+)"/u)?.groups?.title ?? ASIDE_LABELS[type] ?? "Note";
			const lines = body.replace(/^\n+/u, "").replace(/\n+$/u, "").split("\n").map((line) => line.trimEnd());
			const [first = "", ...rest] = lines;
			return `${[`> **${title}:** ${first}`, ...rest.map((line) => `> ${line}`)].join("\n")}\n\n`;
		},
	);

	text = text.replace(/<CodePackageManagers\b(?<attributes>[^>]*)\/>\n?/gu, (match: string, groups: ReplaceGroups) => {
		const packages = groups.attributes?.match(/\bpackages="(?<packages>[^"]+)"/u)?.groups?.packages ?? "@pplnd/core";
		return `${
			[
				"Install with your package manager:",
				"",
				"```sh",
				`pnpm add ${packages}`,
				`npm install ${packages}`,
				`yarn add ${packages}`,
				`bun add ${packages}`,
				"```",
				"",
			].join("\n")
		}\n`;
	});

	text = text.replace(
		/<ExportsTable\b[^>]*\/>\n?/gu,
		() =>
			EXPORT_DOMAINS.map((domain) =>
				[
					`### ${domain.title}`,
					"",
					domain.description,
					"",
					`Exports: ${domain.exports.map((name) => `\`${name}\``).join(", ")}`,
					"",
				].join("\n")
			).join("\n"),
	);

	text = text.replace(/<BundleSizes\b[^>]*\/>\n?/gu, () => {
		const rows = Object.values(MODULE_BUNDLE_SIZES).sort((left, right) => left.module.localeCompare(right.module, "en"))
			.map(({ module, formatted }) => `| \`${module}\` | ${formatted} |`);
		return `${
			[
				"### Standalone module sizes (tree-shaken)",
				"",
				"Each size covers one import and its dependencies, minified and gzipped. Imports can share code in a combined bundle.",
				"",
				"| Import | Size |",
				"| ------ | ---- |",
				...rows,
				"",
			].join("\n")
		}\n`;
	});

	return text;
}

// MDX import/export statements are build wiring; the prose stands alone.
// Strip them only OUTSIDE code fences — fenced example code legitimately
// begins with `import`. Unbalanced fences would flip the tracker and blind
// the strip, so the traversal asserts balance as a hard failure: a miscounted
// fence means the emitted examples may be corrupted and the build must stop.
function stripWiring(text: string, source: string): string {
	let outsideFence = true;
	const lines = text.split("\n").filter((line) => {
		if (/^```/u.test(line)) {
			outsideFence = !outsideFence;
			return true;
		}
		return outsideFence ? !/^(?:import|export)\s/u.test(line) : true;
	});
	if (!outsideFence) {
		throw new Error(`${path.relative(process.cwd(), source)}: unbalanced code fences; refusing to emit`);
	}
	return lines.join("\n");
}

function toMarkdown(source: string): string {
	const text = fs.readFileSync(source, "utf8");
	const { title, description } = parseFrontmatter(text);
	let markdown = text.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/u, "");
	markdown = convertComponents(markdown);
	markdown = stripWiring(markdown, source);
	const heading = title || derivedTitle(source);
	const lead = description ? `# ${heading}\n\n${description}\n\n` : `# ${heading}\n\n`;
	return `${lead}${markdown.replace(/^\n+/u, "").trimEnd()}\n`;
}

const sources = collectSources(contentRoot);
let emitted = 0;
const problems: string[] = [];

for (const source of sources) {
	// Astro's content-layer slugifies ids to lowercase; the typedoc-generated
	// sources are CamelCase on disk. Derive the URL from the LOWERCASED path —
	// a case-insensitive local filesystem hides the mismatch, CI (Linux) and
	// the Workers assets manifest do not.
	const relative = path.relative(contentRoot, source).replace(/\.(?:md|mdx)$/iu, "").toLowerCase();
	const isSectionRoot = /(?:^|\/)index$/u.test(relative);
	const markdownRelative = isSectionRoot ? relative.replace(/(?:^|\/)index$/u, "") : relative;
	const markdownPath = path.join(distRoot, `${markdownRelative}.md`);
	const pagePath = path.join(distRoot, markdownRelative, "index.html");
	// Every emitted .md must mirror a built page; a mismatch means the URL
	// mapping diverged from the Astro build and the alternate links would lie.
	if (!fs.existsSync(pagePath)) {
		problems.push(`no built page for markdown counterpart: ${markdownRelative}.md`);
		continue;
	}
	fs.writeFileSync(markdownPath, toMarkdown(source), "utf8");
	emitted += 1;
}

if (problems.length > 0) {
	for (const problem of problems) {
		console.error(problem);
	}
	process.exit(1);
}

console.log(`Doc markdown: ${emitted} files emitted.`);

// Shared markdown conversion for the emitted per-page `.md` files and the
// llms.txt / llms-full.txt endpoints. MDX components have no meaning outside
// the Astro build, so the content-facing ones convert to markdown equivalents
// and build wiring is stripped before anything is emitted.
import path from "node:path";
import { MODULE_BUNDLE_SIZES } from "../data/bundle-sizes.ts";
import { EXPORT_DOMAINS } from "../data/export-domains.ts";

export interface Frontmatter {
	readonly title: string;
	readonly description: string;
}

// YAML frontmatter carries the page title and description the layout renders
// outside the body; lift both back into the markdown so the emitted document
// identifies itself. Generated API pages quote their scalars, so a quoted value
// is unquoted here — the emitted H1 and lead must never carry YAML syntax.
function unquoteYamlScalar(raw: string): string {
	const trimmed = raw.trim();
	if (trimmed.length >= 2 && trimmed.startsWith('"') && trimmed.endsWith('"')) {
		return trimmed.slice(1, -1).replace(/\\(?<escaped>["\\])/gu, "$<escaped>");
	}
	if (trimmed.length >= 2 && trimmed.startsWith("'") && trimmed.endsWith("'")) {
		return trimmed.slice(1, -1).replaceAll("''", "'");
	}
	return trimmed;
}

export function parseFrontmatter(text: string): Frontmatter {
	const block = text.match(/^---\r?\n(?<block>[\s\S]*?)\r?\n---\r?\n/u)?.groups?.block ?? "";
	const value = (key: string): string =>
		unquoteYamlScalar(block.match(new RegExp(`^${key}:\\s*(?<value>.+)$`, "mu"))?.groups?.value ?? "");
	return { title: value("title"), description: value("description") };
}

// The layout derives headings for typedoc-generated pages that carry no
// frontmatter title; mirror its fallback exactly so the markdown H1 matches
// the rendered page. Accepts a slash-separated collection id or a
// content-relative source path.
export function derivedTitle(idOrSource: string): string {
	const id = idOrSource.replace(/\\/gu, "/").replace(/\.(?:md|mdx)$/iu, "").replace(/^\/+|\/+$/gu, "").toLowerCase()
		.replace(/(?:\/index)+$/u, "");
	if (id === "api" || id === "api/readme") {
		return "API Reference";
	}
	const segments = id.split("/");
	const base = segments.at(-1) ?? "";
	if (base === "readme" || base === "index") {
		return segments.at(-2) ?? base;
	}
	return base;
}

const ASIDE_LABELS: Record<string, string> = { note: "Note", tip: "Tip", caution: "Caution", danger: "Warning" };
type ReplaceGroups = Record<string, string | undefined>;

// MDX components have no meaning outside the Astro build. Convert the few
// content-facing ones to their markdown equivalents instead of leaving raw
// tags for agents to trip over.
export function convertComponents(text: string): string {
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

const FENCE_LINE = /^\s*(?:>\s*)*(?:```|~~~)/u;

export function isFenceLine(line: string): boolean {
	return FENCE_LINE.test(line);
}

// MDX import/export statements are build wiring; the prose stands alone.
// Strip them only OUTSIDE code fences — fenced example code legitimately
// begins with `import`. Unbalanced fences would flip the tracker and blind
// the strip, so the traversal asserts balance as a hard failure: a miscounted
// fence means the emitted examples may be corrupted and the build must stop.
export function stripWiring(text: string, source: string): string {
	let outsideFence = true;
	const lines = text.split("\n").filter((line) => {
		if (isFenceLine(line)) {
			outsideFence = !outsideFence;
			return true;
		}
		return outsideFence ? !/^(?:import|export)\s/u.test(line) : true;
	});
	if (!outsideFence) {
		const label = path.isAbsolute(source) ? path.relative(process.cwd(), source) : source;
		throw new Error(`${label}: unbalanced code fences; refusing to emit`);
	}
	return lines.join("\n");
}

// Convert an authored markdown/MDX body (frontmatter already removed) into
// standalone markdown without MDX wiring or raw components.
export function convertBody(body: string, source: string): string {
	return stripWiring(convertComponents(body), source);
}

export interface MarkdownDocument {
	readonly id: string;
	readonly text: string;
	readonly title?: string;
	readonly description?: string;
}

export function toMarkdown({ id, text, title, description }: MarkdownDocument): string {
	const frontmatter = parseFrontmatter(text);
	const body = text.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/u, "");
	const markdown = convertBody(body, id);
	const heading = title || frontmatter.title || derivedTitle(id);
	const leadText = description || frontmatter.description;
	const lead = leadText ? `# ${heading}\n\n${leadText}\n\n` : `# ${heading}\n\n`;
	return `${lead}${markdown.replace(/^\n+/u, "").trimEnd()}\n`;
}

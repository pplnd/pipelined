import { getCollection } from "astro:content";
import { convertBody, derivedTitle, isFenceLine } from "./lib/doc-markdown.ts";

const base = "https://pplnd.dev";
const RAW_MDX_TAGS = ["<Aside", "<CodePackageManagers", "<ExportsTable", "<BundleSizes"];

interface DocsGroup {
	readonly title: string;
	readonly matches: (id: string) => boolean;
}

const inSection = (section: string) => (id: string) => id === section || id.startsWith(`${section}/`);

const groups: DocsGroup[] = [
	{ title: "Start here", matches: inSection("basics") },
	{ title: "Module guides", matches: inSection("guides") },
	{ title: "Checked recipes", matches: inSection("recipes") },
	{ title: "API reference", matches: inSection("api") },
	{ title: "Appendix", matches: inSection("appendix") },
	{ title: "Contributing", matches: inSection("contributing") },
];

function firstProseLine(markdown: string): string | undefined {
	let outsideFence = true;
	for (const line of markdown.split("\n")) {
		if (isFenceLine(line)) {
			outsideFence = !outsideFence;
			continue;
		}
		if (!outsideFence) {
			continue;
		}
		const trimmed = line.trim();
		if (!trimmed) {
			continue;
		}
		if (
			/^#{1,6}\s/u.test(trimmed)
			|| /^>/u.test(trimmed)
			|| /^(?:[-*+]|\d+\.)\s/u.test(trimmed)
			|| /^\|/u.test(trimmed)
			|| /^(?:[-*_]\s*){3,}$/u.test(trimmed)
			|| /^</u.test(trimmed)
			|| /^Defined in:/u.test(trimmed)
		) {
			continue;
		}
		return trimmed;
	}
	return undefined;
}

function prefixRootLinks(text: string): string {
	let outsideFence = true;
	return text.split("\n").map((line) => {
		if (isFenceLine(line)) {
			outsideFence = !outsideFence;
			return line;
		}
		return outsideFence ? line.replaceAll(/\]\(\/(?!\/)/gu, "](https://pplnd.dev/") : line;
	}).join("\n");
}

function assertNoRawMdx(text: string): void {
	let outsideFence = true;
	for (const line of text.split("\n")) {
		if (isFenceLine(line)) {
			outsideFence = !outsideFence;
			continue;
		}
		if (!outsideFence) {
			continue;
		}
		if (/^import\s.*components\//u.test(line) || RAW_MDX_TAGS.some((tag) => line.includes(tag))) {
			throw new Error(`llms-full.txt still contains raw MDX outside a code fence: ${line.trim()}`);
		}
	}
}

export async function llmsText(full: boolean): Promise<Response> {
	const entries = (await getCollection("docs")).sort((left, right) => left.id.localeCompare(right.id, "en"));
	const unmatched = new Set(
		entries.filter((entry) => !groups.some(({ matches }) => matches(entry.id))).map((entry) => entry.id),
	);
	const sections: DocsGroup[] = unmatched.size > 0
		? [...groups, { title: "Other", matches: (id) => unmatched.has(id) }]
		: groups;
	const lines = [
		"# pipelined",
		"",
		"> Typed errors, explicit optional values, and composable pipelines for TypeScript.",
		"",
		"License: BSD-3-Clause (https://github.com/pplnd/pipelined/blob/main/LICENCE)",
		"",
		"Agents: use the MCP server `@pplnd/mcp` (`npx -y @pplnd/mcp`), or `Accept: text/markdown` on any page.",
		"",
		full
			? "Browse the [document index](https://pplnd.dev/llms.txt)."
			: "Read the [complete text](https://pplnd.dev/llms-full.txt).",
		"",
	];
	for (const group of sections) {
		const selected = entries.filter(({ id }) => group.matches(id));
		lines.push(`## ${group.title}`, "");
		for (const entry of selected) {
			const body = convertBody(entry.body ?? "", entry.id);
			const title = entry.data.title || derivedTitle(entry.id);
			const url = `${base}/${entry.id}/`;
			if (full) {
				lines.push(`### ${title}`, "", url, "", prefixRootLinks(body).replace(/^\n+/u, "").trimEnd(), "");
			} else {
				const description = entry.data.description || firstProseLine(body);
				lines.push(`- [${title}](${url})${description ? `: ${description}` : ""}`);
			}
		}
		lines.push("");
	}
	const text = lines.join("\n");
	if (full) {
		assertNoRawMdx(text);
	}
	return new Response(text, { headers: { "Content-Type": "text/plain; charset=utf-8" } });
}

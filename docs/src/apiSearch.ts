import fs from "node:fs";
import path from "node:path";
import { SEARCH_ITEMS, type SearchEntry } from "./nav";

function resolveApiRoot(): string | null {
	const candidates = [
		path.resolve(process.cwd(), "src/content/docs/api"),
		path.resolve(process.cwd(), "docs/src/content/docs/api"),
		path.resolve(import.meta.dirname, "content/docs/api"),
	];
	return candidates.find((candidate) => fs.existsSync(candidate)) ?? null;
}

const SKIP_HEADINGS = new Set([
	"Type Parameters",
	"Parameters",
	"Returns",
	"See",
	"Example",
	"Call Signature",
	"Type Declaration",
	"Remarks",
	"Throws",
	"Indexable",
	"Properties",
]);

function slugifyHeading(text: string): string {
	return text.toLowerCase().replace(/\\\[|\\\]/gu, "").replace(/[^a-z0-9 _-]/gu, "").trim().replace(/\s+/gu, "-")
		.replace(/-+/gu, "-");
}

function nextAnchor(rawHeading: string, counts: Map<string, number>): string {
	const base = slugifyHeading(rawHeading);
	const seen = counts.get(base) ?? 0;
	counts.set(base, seen + 1);
	return seen === 0 ? base : `${base}-${seen}`;
}

interface ParsedDoc {
	readonly lines: string[];
	readonly description: string;
}

function parseFrontmatterValue(raw: string): string {
	const trimmed = raw.trim();
	if (trimmed.length >= 2 && trimmed.startsWith('"') && trimmed.endsWith('"')) {
		return trimmed.slice(1, -1).replace(/\\(?<escaped>["\\])/gu, "$<escaped>");
	}
	return trimmed;
}

function readDoc(filePath: string): ParsedDoc {
	const rawLines = fs.readFileSync(filePath, "utf8").split(/\r?\n/u);
	if (rawLines[0] === "---") {
		let closeIdx = -1;
		for (let i = 1; i < rawLines.length; i++) {
			if (rawLines[i] === "---") {
				closeIdx = i;
				break;
			}
		}
		if (closeIdx !== -1) {
			let description = "";
			for (let i = 1; i < closeIdx; i++) {
				const m = rawLines[i]!.match(/^description:\s*(?<value>.*)$/u);
				if (m) {
					description = parseFrontmatterValue(m.groups!.value!);
				}
			}
			return { lines: rawLines.slice(closeIdx + 1), description };
		}
	}
	return { lines: rawLines, description: "" };
}

function firstSummaryLine(lines: readonly string[], startIdx: number): string {
	const limit = Math.min(lines.length, startIdx + 18);
	for (let i = startIdx; i < limit; i++) {
		const line = lines[i]!.trim();
		if (
			!line
			|| line.startsWith(">")
			|| line.startsWith("#")
			|| line.startsWith("Defined in:")
			|| line.startsWith("```")
			|| line === "***"
		) {
			continue;
		}
		return line.replace(/\[(?<label>[^\]]+)\]\([^)]+\)/gu, "$<label>").replace(/`/gu, "").replace(
			/\\(?<escaped>[<>|[\]])/gu,
			"$<escaped>",
		);
	}
	return "";
}

function flattenDeclaredType(line: string): string {
	const match = line.match(/^>\s*(?:`[^`]+`\s+)*\*\*[^*]+\*\*\s*\??\s*:\s*(?<type>.*)$/u);
	if (!match) {
		return "";
	}
	const flattened = match.groups!.type!.replace(/\[(?<label>[^\]]+)\]\([^)]+\)/gu, "$<label>").replace(/`/gu, "")
		.replace(/\\(?<escaped>[<>|[\]])/gu, "$<escaped>").replace(/\s+/gu, " ").trim();
	return flattened.length > 140 ? `${flattened.slice(0, 140).trimEnd()}…` : flattened;
}

function memberFallbackDescription(
	lines: readonly string[],
	startIdx: number,
	section: string,
	prefix: string,
): string {
	let idx = startIdx;
	while (idx < lines.length && lines[idx]!.trim() === "") {
		idx++;
	}
	const firstLine = idx < lines.length ? lines[idx]!.trim() : "";
	const declaredType = firstLine.startsWith(">") ? flattenDeclaredType(firstLine) : "";
	if (declaredType) {
		return declaredType;
	}
	return section === "Properties" ? `Property of ${prefix}.` : `Member of ${prefix}.`;
}

function collectTypeAliasProperties(
	lines: readonly string[],
	prefix: string,
	baseHref: string,
	metaLabel: string,
	out: SearchEntry[],
): void {
	let section: string | null = null;
	const counts = new Map<string, number>();

	for (let i = 0; i < lines.length; i++) {
		const m = lines[i]!.match(/^(?<hashes>#{2,6})\s+(?<heading>.+)$/u);
		if (!m) {
			continue;
		}
		const level = m.groups!.hashes!.length;
		const rawHeading = m.groups!.heading!.trim();
		const anchor = nextAnchor(rawHeading, counts);

		if (level === 2) {
			section = rawHeading === "Properties" || rawHeading === "Type Declaration" ? rawHeading : null;
			continue;
		}
		if (!section || level !== 3 || rawHeading.startsWith("\\[")) {
			continue;
		}

		const cleanName = rawHeading.replace(/\\\?/gu, "?").replace(/\?$/u, "");
		const summary = firstSummaryLine(lines, i + 1);
		out.push({
			label: `${prefix}.${cleanName}`,
			href: `${baseHref}#${anchor}`,
			section: "API Reference",
			meta: metaLabel,
			desc: summary || memberFallbackDescription(lines, i + 1, section, prefix),
		});
	}
}

export function getApiSearchEntries(): SearchEntry[] {
	const apiRoot = resolveApiRoot();
	if (!apiRoot) {
		return [];
	}
	const entries: SearchEntry[] = [];

	const fnDir = path.join(apiRoot, "functions");
	if (fs.existsSync(fnDir)) {
		for (const file of fs.readdirSync(fnDir).sort()) {
			if (!file.endsWith(".md")) {
				continue;
			}
			const name = path.basename(file, ".md");
			const { lines, description } = readDoc(path.join(fnDir, file));
			entries.push({
				label: `${name}()`,
				href: `/api/functions/${name.toLowerCase()}/`,
				section: "API Reference",
				meta: "API · Function",
				desc: description || firstSummaryLine(lines, 0),
			});
		}
	}

	const typeDir = path.join(apiRoot, "type-aliases");
	if (fs.existsSync(typeDir)) {
		for (const file of fs.readdirSync(typeDir).sort()) {
			if (!file.endsWith(".md")) {
				continue;
			}
			const name = path.basename(file, ".md");
			const baseHref = `/api/type-aliases/${name.toLowerCase()}/`;
			const { lines, description } = readDoc(path.join(typeDir, file));
			entries.push({
				label: `type ${name}`,
				href: baseHref,
				section: "API Reference",
				meta: "API · Type",
				desc: description || firstSummaryLine(lines, 0),
			});
			collectTypeAliasProperties(lines, name, baseHref, `API · ${name}`, entries);
		}
	}

	const nsRoot = path.join(apiRoot, "core/namespaces");
	if (fs.existsSync(nsRoot)) {
		for (const ns of fs.readdirSync(nsRoot).sort()) {
			const nsHref = `/api/core/namespaces/${ns.toLowerCase()}/readme/`;
			const readmePath = path.join(nsRoot, ns, "README.md");
			if (fs.existsSync(readmePath)) {
				const { lines, description } = readDoc(readmePath);
				entries.push({
					label: `${ns} namespace`,
					href: nsHref,
					section: "API Reference",
					meta: "API · Namespace",
					desc: description || firstSummaryLine(lines, 0) || `Types under ${ns}`,
				});
			}

			const taDir = path.join(nsRoot, ns, "type-aliases");
			if (!fs.existsSync(taDir)) {
				continue;
			}
			for (const file of fs.readdirSync(taDir).sort()) {
				if (!file.endsWith(".md")) {
					continue;
				}
				const name = path.basename(file, ".md");
				const baseHref = `/api/core/namespaces/${ns.toLowerCase()}/type-aliases/${name.toLowerCase()}/`;
				const { lines, description } = readDoc(path.join(taDir, file));
				entries.push({
					label: `${ns}.${name}`,
					href: baseHref,
					section: "API Reference",
					meta: "API · Type",
					desc: description || firstSummaryLine(lines, 0),
				});
				collectTypeAliasProperties(lines, `${ns}.${name}`, baseHref, `API · ${ns}.${name}`, entries);
			}
		}
	}

	const varDir = path.join(apiRoot, "variables");
	if (fs.existsSync(varDir)) {
		for (const file of fs.readdirSync(varDir).sort()) {
			if (!file.endsWith(".md")) {
				continue;
			}
			const mod = path.basename(file, ".md");
			const baseHref = `/api/variables/${mod.toLowerCase()}/`;
			const { lines, description } = readDoc(path.join(varDir, file));

			entries.push({
				label: mod,
				href: baseHref,
				section: "API Reference",
				meta: "API · Module",
				desc: description || firstSummaryLine(lines, 0) || `${mod} API reference`,
			});

			const counts = new Map<string, number>();
			for (let i = 0; i < lines.length; i++) {
				const m = lines[i]!.match(/^(?<hashes>#{2,6})\s+(?<heading>.+)$/u);
				if (!m) {
					continue;
				}
				const level = m.groups!.hashes!.length;
				const rawHeading = m.groups!.heading!.trim();
				const anchor = nextAnchor(rawHeading, counts);

				if (SKIP_HEADINGS.has(rawHeading)) {
					continue;
				}
				if (level === 3 || (level === 4 && rawHeading.includes("."))) {
					const cleanMember = rawHeading.replace(/\\\?/gu, "?").replace(/\?$/u, "");
					entries.push({
						label: `${mod}.${cleanMember}`,
						href: `${baseHref}#${anchor}`,
						section: "API Reference",
						meta: `API · ${mod}`,
						desc: firstSummaryLine(lines, i + 1),
					});
				}
			}
		}
	}

	return entries;
}

export function getAllSearchItems(): SearchEntry[] {
	return [...SEARCH_ITEMS, ...getApiSearchEntries()];
}

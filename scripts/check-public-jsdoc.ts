import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

/**
 * Verifies every exported type in the shipped declaration bundles carries JSDoc.
 *
 * Editors load `dist/index.d.ts`, so a type alias without a doc comment renders an empty
 * hover tooltip even when the source looks documented elsewhere. The check runs on the
 * built declarations because that is the artifact consumers read.
 */

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const DECLARATION_TARGETS = ["packages/core/dist/index.d.ts", "packages/react/dist/index.d.ts"] as const;

interface Gap {
	readonly file: string;
	readonly symbol: string;
}

interface ScanState {
	readonly gaps: Gap[];
	readonly checked: number;
}

const NAMESPACE_OPEN = /^export declare namespace (?<name>\w+) \{$/u;
const NAMESPACE_CLOSE = /^\}$/u;
const NAMESPACE_TYPE = /^  type (?<name>\w+)/u;
const TOP_LEVEL_TYPE = /^export (?:type|interface) (?<name>\w+)/u;

/**
 * A type is documented when a `/**` comment starts on its own line or opens the contiguous
 * comment block directly above it.
 */
const hasLeadingDoc = (lines: readonly string[], index: number): boolean => {
	if ((lines[index] ?? "").trimStart().startsWith("/**")) { return true; }
	let cursor = index - 1;
	while (cursor >= 0) {
		const text = (lines[cursor] ?? "").trimStart();
		if (text.startsWith("/**")) { return true; }
		if (text.startsWith("*/") || text.startsWith("*")) {
			cursor--;
			continue;
		}
		return false;
	}
	return false;
};

const scanDeclarationFile = (relativePath: string): ScanState => {
	const absolutePath = path.join(ROOT, relativePath);
	if (!fs.existsSync(absolutePath)) {
		throw new Error(`[check-public-jsdoc] ${relativePath} is missing — run \`pnpm build\` first.`);
	}
	const lines = fs.readFileSync(absolutePath, "utf8").split("\n");
	const gaps: Gap[] = [];
	let checked = 0;
	let namespace: string | null = null;
	for (let index = 0; index < lines.length; index++) {
		const line = lines[index] ?? "";
		const namespaceOpen = NAMESPACE_OPEN.exec(line);
		if (namespaceOpen?.groups?.name !== undefined) {
			namespace = namespaceOpen.groups.name;
			continue;
		}
		if (namespace !== null && NAMESPACE_CLOSE.test(line)) {
			namespace = null;
			continue;
		}
		const memberType = namespace === null ? null : NAMESPACE_TYPE.exec(line);
		if (memberType?.groups?.name !== undefined) {
			checked++;
			if (!hasLeadingDoc(lines, index)) {
				gaps.push({ file: relativePath, symbol: `${namespace}.${memberType.groups.name}` });
			}
			continue;
		}
		if (namespace !== null) { continue; }
		const topLevel = TOP_LEVEL_TYPE.exec(line);
		if (topLevel?.groups?.name !== undefined) {
			checked++;
			if (!hasLeadingDoc(lines, index)) {
				gaps.push({ file: relativePath, symbol: topLevel.groups.name });
			}
		}
	}
	return { gaps, checked };
};

let totalChecked = 0;
const allGaps: Gap[] = [];
for (const target of DECLARATION_TARGETS) {
	const state = scanDeclarationFile(target);
	totalChecked += state.checked;
	allGaps.push(...state.gaps);
}

if (allGaps.length > 0) {
	for (const gap of allGaps) {
		process.stderr.write(`[check-public-jsdoc] ${gap.file}: ${gap.symbol} has no JSDoc\n`);
	}
	process.stderr.write(`[check-public-jsdoc] ${allGaps.length} of ${totalChecked} exported types lack documentation\n`);
	process.exitCode = 1;
} else {
	process.stdout.write(`[check-public-jsdoc] ${totalChecked} exported types documented\n`);
}

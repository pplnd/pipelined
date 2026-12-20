import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

import { runTsc } from "./check-doc-examples.ts";

// Gate for Kanzo #568: stitches every `ts` / `typescript` / `tsx` fence of a guide into one
// continuing program (declarations carry forward, imports are hoisted and merged) and reports
// per-fence diagnostics. A guide containing a `tsx` fence is compiled as `.tsx` so JSX is
// checked against `@pplnd/react`. Guides that redeclare root-scope names across fences restart
// context; those fences are split into independent segments and reported per guide. A fence
// whose info string carries `no-check` (for example ```ts no-check) is illustrative: it is
// skipped before stitching, contributes no imports or declarations, and is listed as skipped
// (illustrative). When a continuing fence redeclares a top-level binding from an earlier fence
// in the same segment, the later binding is renamed inside that fence with a deterministic
// per-fence suffix and reported as a collision warning; bindings that cannot be renamed safely
// (exported or referenced from a later fence) stay stitch-conflict with a reason. The script
// exits non-zero when a classifiable fence has diagnostics; unclassifiable fragments and
// collision warnings remain report-only.
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const REPORT_PATH = "/tmp/pplnd-guide-fences/report.md";
const FENCE_START = /^\s*`{3}\s*(?<info>[^`]*)$/u;
const NO_CHECK_MARKER = "no-check";
const IMPORT_START = /^\s*import\s+(?!\()/u;
const NAMED_IMPORT = /^import\s+(?<type>type\s+)?\{(?<specifiers>[\s\S]*)\}\s+from\s+(?<module>["'][^"']+["'])\s*;?$/u;

// Redeclaring a root-scope name across fences means the guide restarted its context
// (for example a "plain version" and a "Result version" of the same function).
const REDECLARE_CODES = new Set(["TS2300", "TS2323", "TS2393", "TS2440", "TS2451"]);
// Diagnostics from illustrative fragments, pseudo-code, or excerpts that omit application
// placeholders. These fences are classified rather than reported as guide defects.
const FRAGMENT_CODES = new Set(["TS2304", "TS2552", "TS2693", "TS1108"]);
const FRAGMENT_CASCADE_CODES = new Set(["TS18004", "TS18046", "TS7006", "TS7031"]);
const UNKNOWN_CASCADE_CODES = new Set(["TS2322", "TS2345", "TS2741"]);
const SYNTAX_ERROR = /^TS1(?!108$)\d\d$/u;

type FenceLanguage = "ts" | "tsx";

interface GuideFence {
	readonly index: number;
	readonly startLine: number;
	readonly endLine: number;
	readonly code: string;
	readonly language: FenceLanguage;
	readonly skipped: boolean;
}

interface CollisionReport {
	readonly name: string;
	readonly fenceIndex: number;
	readonly fenceStartLine: number;
	readonly fenceEndLine: number;
	readonly earlierFenceIndex: number;
	readonly earlierStartLine: number;
	readonly earlierEndLine: number;
	readonly renamedTo?: string;
	readonly reason?: string;
}

interface ExtractedGuide {
	readonly file: string;
	readonly relative: string;
	readonly fences: readonly GuideFence[];
	readonly excluded: number;
}

interface RawImport {
	readonly statement: string;
	readonly fenceIndex: number;
	readonly fenceLine: number;
}

interface LineOwner {
	readonly kind: "fence" | "import";
	readonly fenceIndex: number;
	readonly fenceLine: number;
}

interface StitchedProgram {
	readonly label: string;
	readonly fences: readonly GuideFence[];
	readonly program: string;
	readonly owners: ReadonlyArray<LineOwner | null>;
}

interface ProgramUnit {
	readonly id: string;
	readonly guideIndex: number;
	readonly segmentIndex: number;
	readonly stitch: StitchedProgram;
}

interface RawDiagnostic {
	readonly file: string;
	readonly line: number;
	readonly column: number;
	readonly code: string;
	readonly message: string;
}

interface LocatedDiagnostic {
	readonly code: string;
	readonly message: string;
	readonly owner: LineOwner | null;
	readonly line: number;
}

interface FenceDiagnostic {
	readonly code: string;
	readonly message: string;
	readonly ownerKind: "fence" | "import";
	readonly fenceIndex: number;
	readonly fenceLine: number;
	readonly guideLine: number;
}

type CompiledFenceStatus = "clean" | "diagnostics" | "fragment" | "parse" | "stitch-conflict";
type FenceStatus = CompiledFenceStatus | "skipped";

interface FenceReport {
	readonly fence: GuideFence;
	readonly status: FenceStatus;
	readonly diagnostics: readonly FenceDiagnostic[];
}

interface RestartBoundary {
	readonly fence: GuideFence;
	readonly diagnostics: readonly LocatedDiagnostic[];
}

interface GuideReport {
	readonly extracted: ExtractedGuide;
	readonly segments: number;
	readonly restartBoundaries: readonly RestartBoundary[];
	readonly fences: readonly FenceReport[];
	readonly collisions: readonly CollisionReport[];
	readonly guideLevel: ReadonlyArray<{ readonly code: string; readonly message: string; readonly line: number; }>;
}

interface Totals {
	readonly guideCount: number;
	readonly basicsCount: number;
	readonly fenceCount: number;
	readonly excludedCount: number;
	readonly skipped: number;
	readonly clean: number;
	readonly diagnostics: number;
	readonly unclassifiable: number;
	readonly tsxFenceCount: number;
	readonly tsxClean: number;
	readonly restartedGuides: number;
	readonly byStatus: Readonly<Record<FenceStatus, number>>;
}

function extractFences(markdown: string, file: string, relative: string): ExtractedGuide {
	const lines = markdown.split(/\r?\n/u);
	const fences: GuideFence[] = [];
	let openLine = 0;
	let info: string | null = null;
	let buffer: string[] = [];
	let excluded = 0;
	for (const [index, line] of lines.entries()) {
		if (info === null) {
			const match = FENCE_START.exec(line);
			if (match) {
				info = match.groups?.info ?? "";
				openLine = index + 1;
				buffer = [];
			}
			continue;
		}
		if (line.trim().startsWith("```")) {
			const infoTokens = info.trim().split(/\s+/u).filter((token) => token.length > 0);
			const language = (infoTokens[0] ?? "").toLowerCase();
			const skipped = infoTokens.slice(1).some((token) => token.toLowerCase() === NO_CHECK_MARKER);
			if (language === "ts" || language === "typescript" || language === "tsx") {
				const normalized: FenceLanguage = language === "tsx" ? "tsx" : "ts";
				fences.push({
					index: fences.length,
					startLine: openLine,
					endLine: index,
					code: buffer.join("\n"),
					language: normalized,
					skipped,
				});
			} else if (language.length > 0) {
				excluded += 1;
			}
			info = null;
			buffer = [];
			continue;
		}
		buffer.push(line);
	}
	if (info !== null) {
		throw new Error(`Unterminated fence in ${relative}`);
	}
	return { file, relative, fences, excluded };
}

function isCompleteImport(statement: string): boolean {
	return /\bfrom\s+["'][^"']+["']\s*;?\s*$/u.test(statement) || /^import\s+["'][^"']+["']\s*;?\s*$/u.test(statement);
}

function extractImports(fence: GuideFence): { readonly imports: RawImport[]; readonly bodyLines: string[]; } {
	const lines = fence.code.split("\n");
	const body = [...lines];
	const imports: RawImport[] = [];
	let lineIndex = 0;
	while (lineIndex < lines.length) {
		const line = lines[lineIndex]!;
		if (!IMPORT_START.test(line)) {
			lineIndex += 1;
			continue;
		}
		const start = lineIndex;
		let statement = line.trim();
		lineIndex += 1;
		while (!isCompleteImport(statement) && lineIndex < lines.length) {
			statement = `${statement}\n${lines[lineIndex]!.trim()}`;
			lineIndex += 1;
		}
		for (let blank = start; blank < lineIndex; blank += 1) {
			body[blank] = "";
		}
		imports.push({ statement, fenceIndex: fence.index, fenceLine: start + 1 });
	}
	return { imports, bodyLines: body };
}

function mergeImports(
	raw: readonly RawImport[],
): {
	readonly statements: string[];
	readonly sources: Array<{ readonly fenceIndex: number; readonly fenceLine: number; }>;
} {
	interface NamedGroup {
		readonly typeOnly: boolean;
		readonly module: string;
		readonly specifiers: string[];
		readonly locals: Set<string>;
		readonly fenceIndex: number;
		readonly fenceLine: number;
	}
	const groups = new Map<string, NamedGroup>();
	const rawStatements: RawImport[] = [];
	const seenRaw = new Set<string>();

	for (const entry of raw) {
		const named = NAMED_IMPORT.exec(entry.statement);
		if (named) {
			const typeOnly = named.groups?.type !== undefined;
			const module = named.groups?.module ?? "";
			const key = `${typeOnly ? "type:" : "value:"}${module}`;
			let group = groups.get(key);
			for (const rawSpecifier of (named.groups?.specifiers ?? "").split(",")) {
				const specifier = rawSpecifier.trim();
				if (specifier.length === 0) {
					continue;
				}
				const withoutType = specifier.replace(/^type\s+/u, "");
				const local = withoutType.includes(" as ") ? withoutType.split(" as ").pop()!.trim() : withoutType;
				if (group === undefined) {
					group = {
						typeOnly,
						module,
						specifiers: [],
						locals: new Set(),
						fenceIndex: entry.fenceIndex,
						fenceLine: entry.fenceLine,
					};
					groups.set(key, group);
				}
				if (group.locals.has(local)) {
					continue;
				}
				group.locals.add(local);
				group.specifiers.push(specifier);
			}
			continue;
		}
		if (seenRaw.has(entry.statement)) {
			continue;
		}
		seenRaw.add(entry.statement);
		rawStatements.push(entry);
	}

	const statements: string[] = [];
	const sources: Array<{ readonly fenceIndex: number; readonly fenceLine: number; }> = [];
	for (const group of groups.values()) {
		if (group.specifiers.length === 0) {
			continue;
		}
		const keyword = group.typeOnly ? "import type" : "import";
		statements.push(`${keyword} { ${group.specifiers.join(", ")} } from ${group.module};`);
		sources.push({ fenceIndex: group.fenceIndex, fenceLine: group.fenceLine });
	}
	for (const entry of rawStatements) {
		statements.push(entry.statement.endsWith(";") ? entry.statement : `${entry.statement};`);
		sources.push({ fenceIndex: entry.fenceIndex, fenceLine: entry.fenceLine });
	}
	return { statements, sources };
}

function stitchFences(label: string, fences: readonly GuideFence[]): StitchedProgram {
	const lines: string[] = [];
	const owners: Array<LineOwner | null> = [];
	const pushLine = (line: string, owner: LineOwner | null): void => {
		lines.push(line);
		owners.push(owner);
	};

	pushLine(`// Stitched guide fences (${label})`, null);
	pushLine("export {};", null);

	const extractedImports = fences.map((fence) => extractImports(fence));
	const merged = mergeImports(extractedImports.flatMap((entry) => entry.imports));
	for (const [index, statement] of merged.statements.entries()) {
		const source = merged.sources[index]!;
		for (const line of statement.split("\n")) {
			pushLine(line, { kind: "import", fenceIndex: source.fenceIndex, fenceLine: source.fenceLine });
		}
	}
	pushLine("", null);

	for (const [fencePosition, fence] of fences.entries()) {
		const { bodyLines } = extractedImports[fencePosition]!;
		for (const [lineIndex, line] of bodyLines.entries()) {
			pushLine(line, { kind: "fence", fenceIndex: fence.index, fenceLine: lineIndex + 1 });
		}
	}
	return { label, fences, program: `${lines.join("\n")}\n`, owners };
}

function listGuides(): ExtractedGuide[] {
	const files = [
		...fs.globSync("docs/src/content/docs/guides/*.md", { cwd: ROOT }).toSorted(),
		...fs.globSync("docs/src/content/docs/basics/*.mdx", { cwd: ROOT }).toSorted(),
	];
	return files.map((relative) => {
		const file = path.join(ROOT, relative);
		return extractFences(fs.readFileSync(file, "utf8"), file, relative);
	});
}

function compileUnits(
	units: readonly ProgramUnit[],
): {
	readonly diagnosticsByUnit: readonly (readonly LocatedDiagnostic[])[];
	readonly other: readonly RawDiagnostic[];
} {
	const cacheRoot = path.join(ROOT, "packages/react/node_modules/.cache");
	fs.mkdirSync(cacheRoot, { recursive: true });
	const tempDirectory = fs.mkdtempSync(path.join(cacheRoot, "guide-fences-"));
	try {
		const files: string[] = [];
		const byFile = new Map<string, ProgramUnit>();
		for (const unit of units) {
			const extension = unit.stitch.fences.some((fence) => fence.language === "tsx") ? "tsx" : "ts";
			const fileName = `${unit.id}.${extension}`;
			const filePath = path.join(tempDirectory, fileName);
			fs.writeFileSync(filePath, unit.stitch.program, "utf8");
			files.push(fileName);
			byFile.set(path.resolve(filePath), unit);
		}

		// Same compiler configuration as check-doc-examples / check-doc-snippets so
		// `@pplnd/core` and `@pplnd/react` resolve against the workspace sources.
		const toConfigPath = (absolute: string): string => path.relative(tempDirectory, absolute).split(path.sep).join("/");
		const tsconfig = {
			compilerOptions: {
				allowImportingTsExtensions: true,
				jsx: "react-jsx",
				lib: ["ESNext", "DOM"],
				module: "ESNext",
				moduleResolution: "bundler",
				noEmit: true,
				paths: {
					"@pplnd/core": [toConfigPath(path.join(ROOT, "packages/core/src/index.ts"))],
					"@pplnd/react": [toConfigPath(path.join(ROOT, "packages/react/src/index.ts"))],
				},
				skipLibCheck: true,
				strict: true,
				target: "ES2022",
				typeRoots: [
					toConfigPath(path.join(ROOT, "node_modules/@types")),
					toConfigPath(path.join(ROOT, "packages/react/node_modules/@types")),
				],
				types: ["node", "react"],
			},
			include: files,
		};
		const configPath = path.join(tempDirectory, "tsconfig.json");
		fs.writeFileSync(configPath, JSON.stringify(tsconfig, null, 2), "utf8");

		const { diagnostics } = runTsc(configPath, tempDirectory);
		const diagnosticsByUnit: LocatedDiagnostic[][] = units.map(() => []);
		const other: RawDiagnostic[] = [];
		for (const diagnostic of diagnostics) {
			if (diagnostic.file === configPath) {
				throw new Error(`Compiler invocation failed: ${diagnostic.code} ${diagnostic.message}`);
			}
			const unit = byFile.get(path.resolve(diagnostic.file));
			if (unit === undefined) {
				other.push(diagnostic);
				continue;
			}
			const owner = unit.stitch.owners[diagnostic.line - 1] ?? null;
			diagnosticsByUnit[units.indexOf(unit)]!.push({
				code: diagnostic.code,
				message: diagnostic.message,
				owner,
				line: diagnostic.line,
			});
		}
		return { diagnosticsByUnit, other };
	} finally {
		fs.rmSync(tempDirectory, { recursive: true, force: true });
	}
}

function classify(diagnostics: readonly FenceDiagnostic[]): CompiledFenceStatus {
	if (diagnostics.length === 0) {
		return "clean";
	}
	if (diagnostics.some((diagnostic) => SYNTAX_ERROR.test(diagnostic.code))) {
		return "parse";
	}
	const hasFragmentAnchor = diagnostics.some((diagnostic) => FRAGMENT_CODES.has(diagnostic.code));
	if (
		diagnostics.every((diagnostic) => FRAGMENT_CODES.has(diagnostic.code) || FRAGMENT_CASCADE_CODES.has(diagnostic.code))
	) {
		return "fragment";
	}
	if (
		hasFragmentAnchor
		&& diagnostics.every((diagnostic) =>
			FRAGMENT_CODES.has(diagnostic.code) || FRAGMENT_CASCADE_CODES.has(diagnostic.code)
			|| (UNKNOWN_CASCADE_CODES.has(diagnostic.code) && /\bunknown\b/iu.test(diagnostic.message))
		)
	) {
		return "fragment";
	}
	if (
		diagnostics.some((diagnostic) => REDECLARE_CODES.has(diagnostic.code))
		&& diagnostics.every((diagnostic) =>
			REDECLARE_CODES.has(diagnostic.code) || FRAGMENT_CODES.has(diagnostic.code)
			|| FRAGMENT_CASCADE_CODES.has(diagnostic.code)
		)
	) {
		return "stitch-conflict";
	}
	return "diagnostics";
}

const VARIABLE_DECLARATION = /^(?:export\s+)?(?:declare\s+)?(?:const|let|var)\s+(?<binding>[^=;]+)/u;
const FUNCTION_DECLARATION = /^(?:export\s+)?(?:declare\s+)?(?:async\s+)?function\s+(?<name>[A-Za-z_$][\w$]*)/u;
const NAMED_DECLARATION =
	/^(?:export\s+)?(?:declare\s+)?(?:abstract\s+)?(?:class|interface|type|enum|namespace)\s+(?<name>[A-Za-z_$][\w$]*)/u;
const IDENTIFIER = /[A-Za-z_$][\w$]*/gu;

function collectDeclaredNames(code: string): Set<string> {
	const names = new Set<string>();
	for (const line of code.split("\n")) {
		const named = NAMED_DECLARATION.exec(line)?.groups?.name;
		if (named !== undefined) {
			names.add(named);
			continue;
		}
		const fn = FUNCTION_DECLARATION.exec(line)?.groups?.name;
		if (fn !== undefined) {
			names.add(fn);
			continue;
		}
		const binding = VARIABLE_DECLARATION.exec(line)?.groups?.binding?.trim();
		if (binding === undefined) {
			continue;
		}
		const identifiers = [...binding.matchAll(IDENTIFIER)].map((item) => item[0]);
		if (binding.startsWith("[") || binding.startsWith("{")) {
			// Destructuring: every identifier before `=` is bound in scope.
			for (const identifier of identifiers) {
				names.add(identifier);
			}
		} else if (identifiers[0] !== undefined) {
			names.add(identifiers[0]);
		}
	}
	return names;
}

function collectImportedNames(fence: GuideFence): Set<string> {
	const names = new Set<string>();
	for (const entry of extractImports(fence).imports) {
		const named = NAMED_IMPORT.exec(entry.statement);
		if (named) {
			for (const rawSpecifier of (named.groups?.specifiers ?? "").split(",")) {
				const specifier = rawSpecifier.trim().replace(/^type\s+/u, "");
				if (specifier.length === 0) {
					continue;
				}
				const local = specifier.includes(" as ") ? specifier.split(" as ").pop()!.trim() : specifier;
				names.add(local);
			}
			continue;
		}
		const namespace = /^import\s+\*\s+as\s+(?<name>[A-Za-z_$][\w$]*)/u.exec(entry.statement)?.groups?.name;
		if (namespace !== undefined) {
			names.add(namespace);
			continue;
		}
		const defaultImport = /^import\s+(?<name>[A-Za-z_$][\w$]*)\s+from\s+/u.exec(entry.statement)?.groups?.name;
		if (defaultImport !== undefined) {
			names.add(defaultImport);
		}
	}
	return names;
}

function referencesName(code: string, name: string): boolean {
	const escaped = name.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
	return new RegExp(`(?<![A-Za-z0-9_$])${escaped}(?![A-Za-z0-9_$])`, "u").test(code);
}

// A fence that redeclares a name from earlier fences is a context restart only when it
// does not also depend on other declarations from that earlier context. A continuing
// guide that reuses a local variable name (`const message`, `const price`) stays in one
// segment and is reported as a stitch-conflict instead of losing its earlier helpers.
function planSegments(
	guide: ExtractedGuide,
	initialDiagnostics: readonly LocatedDiagnostic[],
): { readonly segments: readonly (readonly GuideFence[])[]; readonly restartBoundaries: readonly RestartBoundary[]; } {
	const active = guide.fences.filter((fence) => !fence.skipped);
	const indexToPosition = new Map(active.map((fence, position) => [fence.index, position]));
	const declarationCache = new Map<number, Set<string>>();
	const declarationsOf = (fence: GuideFence): Set<string> => {
		let names = declarationCache.get(fence.index);
		if (names === undefined) {
			names = collectDeclaredNames(fence.code);
			declarationCache.set(fence.index, names);
		}
		return names;
	};
	const boundaryDiagnostics = new Map<number, LocatedDiagnostic[]>();
	for (const diagnostic of initialDiagnostics) {
		const { owner } = diagnostic;
		if (owner === null || !REDECLARE_CODES.has(diagnostic.code)) {
			continue;
		}
		const position = indexToPosition.get(owner.fenceIndex);
		if (position === undefined || position === 0) {
			continue;
		}
		const list = boundaryDiagnostics.get(position) ?? [];
		list.push(diagnostic);
		boundaryDiagnostics.set(position, list);
	}
	const candidates = [...boundaryDiagnostics.keys()].toSorted((left, right) => left - right);
	const segments: GuideFence[][] = [];
	const restartBoundaries: RestartBoundary[] = [];
	let start = 0;
	for (const candidate of candidates) {
		if (candidate <= start) {
			continue;
		}
		const fence = active[candidate]!;
		const ownNames = new Set([...declarationsOf(fence), ...collectImportedNames(fence)]);
		const earlierNames = new Set<string>();
		for (const earlier of active.slice(start, candidate)) {
			for (const name of declarationsOf(earlier)) {
				if (!ownNames.has(name)) {
					earlierNames.add(name);
				}
			}
		}
		const dependsOnEarlier = [...earlierNames].some((name) => referencesName(fence.code, name));
		if (dependsOnEarlier) {
			continue;
		}
		segments.push([...active.slice(start, candidate)]);
		restartBoundaries.push({ fence, diagnostics: boundaryDiagnostics.get(candidate)! });
		start = candidate;
	}
	segments.push([...active.slice(start)]);
	return { segments, restartBoundaries };
}

function isExportedDeclaration(code: string, name: string): boolean {
	for (const line of code.split("\n")) {
		if (!/^\s*export\b/u.test(line)) {
			continue;
		}
		if (collectDeclaredNames(line).has(name)) {
			return true;
		}
		const exportedList = /^\s*export\s*\{(?<list>[^}]*)\}/u.exec(line)?.groups?.list;
		if (exportedList !== undefined) {
			for (const identifier of exportedList.matchAll(IDENTIFIER)) {
				if (identifier[0] === name) {
					return true;
				}
			}
		}
	}
	return false;
}

function redeclaredNamesForFence(fence: GuideFence, diagnostics: readonly LocatedDiagnostic[]): Set<string> {
	const names = new Set<string>();
	for (const diagnostic of diagnostics) {
		const { owner } = diagnostic;
		if (
			owner === null || owner.kind !== "fence" || owner.fenceIndex !== fence.index || !REDECLARE_CODES.has(diagnostic.code)
		) {
			continue;
		}
		const quoted = /'(?<name>[A-Za-z_$][\w$]*)'/u.exec(diagnostic.message)?.groups?.name;
		if (quoted !== undefined) {
			names.add(quoted);
			continue;
		}
		const line = fence.code.split("\n")[owner.fenceLine - 1] ?? "";
		for (const name of collectDeclaredNames(line)) {
			names.add(name);
		}
	}
	return names;
}

// Identifier-aware rename for the stitched program only. Comments, string literals, template
// literal text, member property names, and object-literal keys stay untouched. A shorthand
// property or destructuring binding `{ name }` is expanded to `{ name: newName }` so the
// property key is preserved while the local reference is renamed.
function renameIdentifiers(code: string, renames: ReadonlyMap<string, string>): string {
	const output: string[] = [];
	const braceStack: boolean[] = [];
	let position = 0;

	const isIdentifierStart = (character: string): boolean => /[A-Za-z_$]/u.test(character);
	const isIdentifierPart = (character: string): boolean => /[A-Za-z0-9_$]/u.test(character);
	const objectLikeBrace = (previous: string): boolean =>
		new Set(["=", "(", "[", ",", ":", "?", "return", "const", "let", "var", "case"]).has(previous);
	const regexAllowed = (previous: string): boolean =>
		previous === ""
		|| new Set([
			"=",
			"(",
			"[",
			"{",
			",",
			";",
			":",
			"!",
			"&",
			"|",
			"?",
			"+",
			"-",
			"*",
			"%",
			"^",
			"~",
			"<",
			">",
			"return",
			"case",
			"throw",
			"typeof",
			"void",
			"delete",
			"in",
			"of",
			"instanceof",
			"new",
			"yield",
			"await",
			"else",
			"do",
			"=>",
		]).has(previous);

	const nextSignificant = (from: number): string => {
		let index = from;
		while (index < code.length && /\s/u.test(code[index]!)) {
			index += 1;
		}
		return code[index] ?? "";
	};

	const readQuoted = (start: number, quote: string): number => {
		let index = start + 1;
		while (index < code.length) {
			if (code[index] === "\\") {
				index += 2;
				continue;
			}
			if (code[index] === quote) {
				return index + 1;
			}
			index += 1;
		}
		return index;
	};

	function readTemplate(start: number): number {
		let index = start + 1;
		while (index < code.length) {
			const character = code[index]!;
			if (character === "\\") {
				index += 2;
				continue;
			}
			if (character === "`") {
				return index + 1;
			}
			if (character === "$" && code[index + 1] === "{") {
				index += 2;
				let depth = 1;
				while (index < code.length && depth > 0) {
					const current = code[index]!;
					if (current === "}") {
						depth -= 1;
						index += 1;
						continue;
					}
					if (current === "{") {
						depth += 1;
						index += 1;
						continue;
					}
					if (current === "'" || current === '"') {
						index = readQuoted(index, current);
						continue;
					}
					if (current === "`") {
						index = readTemplate(index);
						continue;
					}
					if (current === "/" && code[index + 1] === "/") {
						const newline = code.indexOf("\n", index);
						index = newline === -1 ? code.length : newline;
						continue;
					}
					if (current === "/" && code[index + 1] === "*") {
						const close = code.indexOf("*/", index + 2);
						index = close === -1 ? code.length : close + 2;
						continue;
					}
					index += 1;
				}
				continue;
			}
			index += 1;
		}
		return index;
	}

	let previous = "";
	while (position < code.length) {
		const character = code[position]!;
		if (/\s/u.test(character)) {
			output.push(character);
			position += 1;
			continue;
		}
		if (character === "/" && code[position + 1] === "/") {
			const newline = code.indexOf("\n", position);
			const end = newline === -1 ? code.length : newline;
			output.push(code.slice(position, end));
			position = end;
			continue;
		}
		if (character === "/" && code[position + 1] === "*") {
			const close = code.indexOf("*/", position + 2);
			const end = close === -1 ? code.length : close + 2;
			output.push(code.slice(position, end));
			position = end;
			continue;
		}
		if (character === "'" || character === '"') {
			const end = readQuoted(position, character);
			output.push(code.slice(position, end));
			position = end;
			previous = "string";
			continue;
		}
		if (character === "`") {
			const end = readTemplate(position);
			output.push(code.slice(position, end));
			position = end;
			previous = "string";
			continue;
		}
		if (character === "/" && regexAllowed(previous)) {
			let index = position + 1;
			let inClass = false;
			while (index < code.length) {
				const current = code[index]!;
				if (current === "\\") {
					index += 2;
					continue;
				}
				if (current === "[") {
					inClass = true;
				} else if (current === "]") {
					inClass = false;
				} else if (current === "/" && !inClass) {
					index += 1;
					break;
				} else if (current === "\n") {
					break;
				}
				index += 1;
			}
			while (index < code.length && /[a-z]/iu.test(code[index]!)) {
				index += 1;
			}
			output.push(code.slice(position, index));
			position = index;
			previous = "regex";
			continue;
		}
		if (isIdentifierStart(character)) {
			let end = position + 1;
			while (end < code.length && isIdentifierPart(code[end]!)) {
				end += 1;
			}
			const word = code.slice(position, end);
			const renamed = renames.get(word);
			if (renamed === undefined) {
				output.push(word);
				previous = word;
				position = end;
				continue;
			}
			if (previous === "." || previous === "?.") {
				output.push(word);
			} else if (braceStack.at(-1) === true && (previous === "{" || previous === ",")) {
				const next = nextSignificant(end);
				if (next === ":" || next === "(") {
					output.push(word);
				} else if (next === "}" || next === ",") {
					output.push(`${word}: ${renamed}`);
				} else {
					output.push(renamed);
				}
			} else {
				output.push(renamed);
			}
			previous = "identifier";
			position = end;
			continue;
		}
		if (character === "{") {
			braceStack.push(objectLikeBrace(previous));
			output.push(character);
			previous = "{";
			position += 1;
			continue;
		}
		if (character === "}") {
			braceStack.pop();
			output.push(character);
			previous = "}";
			position += 1;
			continue;
		}
		if (character === "." && code.startsWith("...", position)) {
			output.push("...");
			previous = "...";
			position += 3;
			continue;
		}
		if (character === "?" && code[position + 1] === ".") {
			output.push("?.");
			previous = "?.";
			position += 2;
			continue;
		}
		if (character === "=" && code[position + 1] === ">") {
			output.push("=>");
			previous = "=>";
			position += 2;
			continue;
		}
		output.push(character);
		previous = character;
		position += 1;
	}
	return output.join("");
}

function renameFenceCode(fence: GuideFence, renames: ReadonlyMap<string, string>): string {
	if (renames.size === 0) {
		return fence.code;
	}
	const extracted = extractImports(fence);
	const originalLines = fence.code.split("\n");
	const renamedBody = renameIdentifiers(extracted.bodyLines.join("\n"), renames).split("\n");
	return originalLines.map((line, index) => {
		const bodyLine = extracted.bodyLines[index] ?? "";
		// Import lines were blanked by extractImports; keep them verbatim so stitching hoists them.
		if (bodyLine === "" && line.trim() !== "") {
			return line;
		}
		return renamedBody[index] ?? line;
	}).join("\n");
}

function planRenames(
	segment: readonly GuideFence[],
	initialDiagnostics: readonly LocatedDiagnostic[],
): { readonly fences: readonly GuideFence[]; readonly collisions: readonly CollisionReport[]; } {
	const declarationsByFence = new Map(segment.map((fence) => [fence.index, collectDeclaredNames(fence.code)]));
	const redeclaredByFence = new Map(
		segment.map((fence) => [fence.index, redeclaredNamesForFence(fence, initialDiagnostics)]),
	);
	const usedNames = new Set<string>();
	for (const fence of segment) {
		for (const name of declarationsByFence.get(fence.index) ?? []) {
			usedNames.add(name);
		}
		for (const name of collectImportedNames(fence)) {
			usedNames.add(name);
		}
	}
	const seenDeclarations = new Map<string, GuideFence>();
	const renameMaps = new Map<number, ReadonlyMap<string, string>>();
	const collisions: CollisionReport[] = [];
	for (const [position, fence] of segment.entries()) {
		const declared = [...(declarationsByFence.get(fence.index) ?? [])];
		const redeclared = redeclaredByFence.get(fence.index) ?? new Set<string>();
		const colliding = declared.filter((name) => seenDeclarations.has(name) && redeclared.has(name));
		if (colliding.length > 0) {
			const planned: Array<{ readonly name: string; readonly earlier: GuideFence; readonly renamedTo: string; }> = [];
			const reasons = new Map<string, string>();
			for (const name of colliding) {
				const earlier = seenDeclarations.get(name)!;
				if (isExportedDeclaration(fence.code, name)) {
					reasons.set(name, "exported binding cannot be renamed");
					continue;
				}
				const laterReference = segment.slice(position + 1).find((later) =>
					!(declarationsByFence.get(later.index)?.has(name) ?? false) && referencesName(later.code, name)
				);
				if (laterReference !== undefined) {
					reasons.set(name, `referenced by later fence ${laterReference.startLine}-${laterReference.endLine}`);
					continue;
				}
				let renamedTo = `${name}__fence${fence.index + 1}`;
				let counter = 2;
				while (usedNames.has(renamedTo)) {
					renamedTo = `${name}__fence${fence.index + 1}_${counter}`;
					counter += 1;
				}
				usedNames.add(renamedTo);
				planned.push({ name, earlier, renamedTo });
			}
			if (planned.length === colliding.length) {
				renameMaps.set(fence.index, new Map(planned.map((item) => [item.name, item.renamedTo])));
				for (const item of planned) {
					collisions.push({
						name: item.name,
						fenceIndex: fence.index,
						fenceStartLine: fence.startLine,
						fenceEndLine: fence.endLine,
						earlierFenceIndex: item.earlier.index,
						earlierStartLine: item.earlier.startLine,
						earlierEndLine: item.earlier.endLine,
						renamedTo: item.renamedTo,
					});
				}
			} else {
				for (const name of colliding) {
					const earlier = seenDeclarations.get(name)!;
					collisions.push({
						name,
						fenceIndex: fence.index,
						fenceStartLine: fence.startLine,
						fenceEndLine: fence.endLine,
						earlierFenceIndex: earlier.index,
						earlierStartLine: earlier.startLine,
						earlierEndLine: earlier.endLine,
						reason: reasons.get(name) ?? "fence not renamed because another colliding binding is unsafe",
					});
				}
			}
		}
		for (const name of declared) {
			if (!seenDeclarations.has(name)) {
				seenDeclarations.set(name, fence);
			}
		}
	}
	const fences = segment.map((fence) => {
		const renames = renameMaps.get(fence.index);
		return renames === undefined || renames.size === 0 ? fence : { ...fence, code: renameFenceCode(fence, renames) };
	});
	return { fences, collisions };
}

function pad(value: number): string {
	return String(value).padStart(3, "0");
}

function analyze(
	guides: readonly ExtractedGuide[],
): {
	readonly reports: readonly GuideReport[];
	readonly totals: Totals;
	readonly otherDiagnostics: readonly RawDiagnostic[];
} {
	const initialUnits: ProgramUnit[] = guides.map((guide, guideIndex) => ({
		id: `guide-${pad(guideIndex + 1)}`,
		guideIndex,
		segmentIndex: 0,
		stitch: stitchFences(guide.relative, guide.fences.filter((fence) => !fence.skipped)),
	}));
	const initial = compileUnits(initialUnits);

	const finalUnits: ProgramUnit[] = [];
	const segmentsByGuide: Array<
		{ readonly segments: readonly (readonly GuideFence[])[]; readonly restartBoundaries: readonly RestartBoundary[]; }
	> = [];
	const collisionsByGuide: CollisionReport[][] = guides.map(() => []);
	for (const [guideIndex, guide] of guides.entries()) {
		const initialDiagnostics = initial.diagnosticsByUnit[guideIndex] ?? [];
		const plan = planSegments(guide, initialDiagnostics);
		segmentsByGuide.push(plan);
		for (const [segmentIndex, fences] of plan.segments.entries()) {
			const renamed = planRenames(fences, initialDiagnostics);
			collisionsByGuide[guideIndex]!.push(...renamed.collisions);
			finalUnits.push({
				id: `guide-${pad(guideIndex + 1)}-seg-${pad(segmentIndex + 1)}`,
				guideIndex,
				segmentIndex,
				stitch: stitchFences(`${guide.relative} segment ${segmentIndex + 1}`, renamed.fences),
			});
		}
	}
	const final = compileUnits(finalUnits);

	const diagnosticsByGuideFence = new Map<number, Map<number, FenceDiagnostic[]>>();
	const guideLevelByGuide = new Map<
		number,
		Array<{ readonly code: string; readonly message: string; readonly line: number; }>
	>();
	for (const [unitIndex, unit] of finalUnits.entries()) {
		const guide = guides[unit.guideIndex]!;
		for (const diagnostic of final.diagnosticsByUnit[unitIndex] ?? []) {
			const { owner } = diagnostic;
			if (owner === null) {
				const list = guideLevelByGuide.get(unit.guideIndex) ?? [];
				list.push({ code: diagnostic.code, message: diagnostic.message, line: diagnostic.line });
				guideLevelByGuide.set(unit.guideIndex, list);
				continue;
			}
			const fence = guide.fences[owner.fenceIndex]!;
			const fenceMap = diagnosticsByGuideFence.get(unit.guideIndex) ?? new Map<number, FenceDiagnostic[]>();
			const list = fenceMap.get(owner.fenceIndex) ?? [];
			list.push({
				code: diagnostic.code,
				message: diagnostic.message,
				ownerKind: owner.kind,
				fenceIndex: owner.fenceIndex,
				fenceLine: owner.fenceLine,
				guideLine: fence.startLine + owner.fenceLine,
			});
			fenceMap.set(owner.fenceIndex, list);
			diagnosticsByGuideFence.set(unit.guideIndex, fenceMap);
		}
	}

	const byStatus: Record<FenceStatus, number> = {
		clean: 0,
		diagnostics: 0,
		fragment: 0,
		parse: 0,
		"stitch-conflict": 0,
		skipped: 0,
	};
	const reports: GuideReport[] = guides.map((extracted, guideIndex) => {
		const fenceMap = diagnosticsByGuideFence.get(guideIndex);
		const plan = segmentsByGuide[guideIndex]!;
		const fences: FenceReport[] = extracted.fences.map((fence) => {
			if (fence.skipped) {
				byStatus.skipped += 1;
				return { fence, status: "skipped", diagnostics: [] };
			}
			const diagnostics = fenceMap?.get(fence.index) ?? [];
			const status = classify(diagnostics);
			byStatus[status] += 1;
			return { fence, status, diagnostics };
		});
		return {
			extracted,
			segments: plan.segments.length,
			restartBoundaries: plan.restartBoundaries,
			fences,
			collisions: collisionsByGuide[guideIndex] ?? [],
			guideLevel: guideLevelByGuide.get(guideIndex) ?? [],
		};
	});

	const tsxFenceCount = guides.reduce(
		(sum, guide) => sum + guide.fences.filter((fence) => fence.language === "tsx").length,
		0,
	);
	const tsxClean = reports.reduce(
		(sum, report) =>
			sum + report.fences.filter((fence) => fence.fence.language === "tsx" && fence.status === "clean").length,
		0,
	);
	const totals: Totals = {
		guideCount: guides.length,
		basicsCount: guides.filter((guide) => guide.relative.startsWith("docs/src/content/docs/basics/")).length,
		fenceCount: guides.reduce((sum, guide) => sum + guide.fences.length, 0),
		excludedCount: guides.reduce((sum, guide) => sum + guide.excluded, 0),
		skipped: byStatus.skipped,
		clean: byStatus.clean,
		diagnostics: byStatus.diagnostics,
		unclassifiable: byStatus.fragment + byStatus.parse + byStatus["stitch-conflict"],
		tsxFenceCount,
		tsxClean,
		restartedGuides: reports.filter((report) => report.restartBoundaries.length > 0).length,
		byStatus,
	};
	return { reports, totals, otherDiagnostics: final.other };
}

function renderReport(
	reports: readonly GuideReport[],
	totals: Totals,
	otherDiagnostics: readonly RawDiagnostic[],
): string {
	const lines: string[] = [];
	lines.push("# Guide fence compile report");
	lines.push("");
	lines.push("Gate from `scripts/check-guide-fences.ts` (Kanzo #568). Each guide's `ts` / `typescript` / `tsx`");
	lines.push("fences are stitched into one program in document order: imports are hoisted and merged, declarations");
	lines.push("carry forward. Guides that redeclare root-scope names across fences restart context; those fences are");
	lines.push("split into independent segments and reported per guide. A fence marked `no-check` in its info string");
	lines.push("(for example ```ts no-check) is illustrative: it is skipped before stitching and listed as skipped.");
	lines.push("A continuing fence that redeclares a top-level binding from an earlier fence in the same segment is");
	lines.push("renamed inside that fence with a per-fence suffix and reported as a collision warning. Diagnostics map");
	lines.push("back to the fence and guide line they came from.");
	lines.push("");
	lines.push("## Totals");
	lines.push("");
	lines.push(
		`- Guides scanned: ${totals.guideCount} (${
			totals.guideCount - totals.basicsCount
		} guides, ${totals.basicsCount} basics)`,
	);
	lines.push(`- Fences (ts/typescript/tsx): ${totals.fenceCount} (excluded non-ts fences: ${totals.excludedCount})`);
	lines.push(`- TSX fences: ${totals.tsxFenceCount} (compiled clean: ${totals.tsxClean})`);
	lines.push(`- Skipped (illustrative): ${totals.skipped}`);
	lines.push(`- Compiled clean: ${totals.clean}`);
	lines.push(`- With diagnostics: ${totals.diagnostics}`);
	lines.push(
		`- Unclassifiable: ${totals.unclassifiable} (fragment: ${totals.byStatus.fragment}, parse: ${totals.byStatus.parse}, stitch-conflict: ${
			totals.byStatus["stitch-conflict"]
		})`,
	);
	lines.push(`- Guides restarted into segments: ${totals.restartedGuides}`);
	if (otherDiagnostics.length > 0) {
		lines.push(`- Compiler diagnostics outside stitched guides: ${otherDiagnostics.length}`);
	}
	lines.push("");
	lines.push("## Guides with diagnostics");
	lines.push("");
	const withDiagnostics = reports.filter((report) => report.fences.some((fence) => fence.status === "diagnostics"));
	if (withDiagnostics.length === 0) {
		lines.push("None.");
	} else {
		for (const report of withDiagnostics) {
			const flagged = report.fences.filter((fence) => fence.status === "diagnostics");
			const count = flagged.reduce((sum, fence) => sum + fence.diagnostics.length, 0);
			lines.push(
				`- ${report.extracted.relative}: ${count} diagnostic(s) across ${flagged.length} fence(s) of ${report.extracted.fences.length}`,
			);
		}
	}
	lines.push("");
	lines.push("## Skipped illustrative fences");
	lines.push("");
	const skippedFences = reports.flatMap((report) =>
		report.fences.filter((fence) => fence.status === "skipped").map((fence) => ({
			relative: report.extracted.relative,
			fence: fence.fence,
		}))
	);
	if (skippedFences.length === 0) {
		lines.push("None.");
	} else {
		lines.push(`- ${skippedFences.length} fence(s) marked \`${NO_CHECK_MARKER}\` and skipped before stitching:`);
		for (const entry of skippedFences) {
			lines.push(`  - ${entry.relative}:${entry.fence.startLine}-${entry.fence.endLine}`);
		}
	}
	lines.push("");
	lines.push("## Collision warnings");
	lines.push("");
	const collisions = reports.flatMap((report) =>
		report.collisions.map((collision) => ({ relative: report.extracted.relative, collision }))
	);
	if (collisions.length === 0) {
		lines.push("None.");
	} else {
		for (const { relative, collision } of collisions) {
			const earlier = `${relative}:${collision.earlierStartLine}-${collision.earlierEndLine}`;
			const current = `${relative}:${collision.fenceStartLine}-${collision.fenceEndLine}`;
			if (collision.renamedTo !== undefined) {
				lines.push(
					`- ${current} reuses "${collision.name}" from ${earlier}; renamed to "${collision.renamedTo}" in this fence`,
				);
			} else {
				lines.push(
					`- ${current} reuses "${collision.name}" from ${earlier}; not renamed (${collision.reason ?? "unsafe"})`,
				);
			}
		}
	}
	lines.push("");
	lines.push("## Guides with context restarts");
	lines.push("");
	const restarted = reports.filter((report) => report.restartBoundaries.length > 0);
	if (restarted.length === 0) {
		lines.push("None.");
	} else {
		for (const report of restarted) {
			const bounds = report.restartBoundaries.map((boundary) =>
				`${boundary.fence.startLine}-${boundary.fence.endLine} (${
					[...new Set(boundary.diagnostics.map((item) => item.code))].join(", ")
				})`
			);
			lines.push(
				`- ${report.extracted.relative}: ${report.restartBoundaries.length} restart(s), ${report.segments} segments, boundaries at ${
					bounds.join("; ")
				}`,
			);
		}
	}
	if (otherDiagnostics.length > 0) {
		lines.push("");
		lines.push("## Compiler diagnostics outside stitched guides");
		lines.push("");
		for (const diagnostic of otherDiagnostics) {
			lines.push(
				`- ${
					path.relative(ROOT, diagnostic.file)
				}:${diagnostic.line}:${diagnostic.column} ${diagnostic.code} ${diagnostic.message}`,
			);
		}
	}
	lines.push("");
	lines.push("## Per-guide details");
	lines.push("");
	for (const report of reports) {
		const skippedCount = report.fences.filter((fence) => fence.status === "skipped").length;
		const skippedNote = skippedCount > 0 ? `, ${skippedCount} skipped` : "";
		const segmentNote = report.restartBoundaries.length > 0 ? `, ${report.segments} segments (context restarts)` : "";
		lines.push(
			`### ${report.extracted.relative} (${report.extracted.fences.length} fence(s)${skippedNote}${segmentNote})`,
		);
		lines.push("");
		if (report.extracted.fences.length === 0) {
			lines.push("- No ts/typescript/tsx fences.");
		}
		for (const fenceReport of report.fences) {
			const { fence, status, diagnostics } = fenceReport;
			const range = `${report.extracted.relative}:${fence.startLine}-${fence.endLine}`;
			if (status === "skipped") {
				lines.push(`- ${range} — skipped (illustrative)`);
				continue;
			}
			if (status === "clean") {
				lines.push(`- ${range} — clean`);
				continue;
			}
			const label = status === "diagnostics" ? "diagnostics" : `unclassifiable (${status})`;
			lines.push(`- ${range} — ${label} (${diagnostics.length})`);
			for (const diagnostic of diagnostics) {
				const origin = diagnostic.ownerKind === "import" ? "hoisted import" : "code";
				lines.push(
					`  - ${diagnostic.code} at line ${diagnostic.guideLine} (${origin} line ${diagnostic.fenceLine}): ${diagnostic.message}`,
				);
			}
		}
		for (const collision of report.collisions) {
			const earlier = `fence ${collision.earlierStartLine}-${collision.earlierEndLine}`;
			const current = `fence ${collision.fenceStartLine}-${collision.fenceEndLine}`;
			if (collision.renamedTo !== undefined) {
				lines.push(
					`- collision warning at ${current}: "${collision.name}" from ${earlier} renamed to "${collision.renamedTo}"`,
				);
			} else {
				lines.push(
					`- collision warning at ${current}: "${collision.name}" from ${earlier} not renamed (${
						collision.reason ?? "unsafe"
					})`,
				);
			}
		}
		for (const boundary of report.restartBoundaries) {
			const codes = [...new Set(boundary.diagnostics.map((diagnostic) => diagnostic.code))].join(", ");
			lines.push(`- context restart at fence ${boundary.fence.startLine}-${boundary.fence.endLine} (${codes})`);
		}
		for (const diagnostic of report.guideLevel) {
			lines.push(`- guide-level ${diagnostic.code} at generated line ${diagnostic.line}: ${diagnostic.message}`);
		}
		lines.push("");
	}
	return `${lines.join("\n")}\n`;
}

function main(): void {
	const guides = listGuides();
	const { reports, totals, otherDiagnostics } = analyze(guides);
	const report = renderReport(reports, totals, otherDiagnostics);
	fs.mkdirSync(path.dirname(REPORT_PATH), { recursive: true });
	fs.writeFileSync(REPORT_PATH, report, "utf8");

	const withDiagnostics = reports.filter((entry) => entry.fences.some((fence) => fence.status === "diagnostics"));
	const withUnclassifiable = reports.filter((entry) =>
		entry.fences.some((fence) => fence.status !== "clean" && fence.status !== "diagnostics" && fence.status !== "skipped")
	);
	const collisionCount = reports.reduce((sum, entry) => sum + entry.collisions.length, 0);
	const renamedCollisionCount = reports.reduce(
		(sum, entry) => sum + entry.collisions.filter((collision) => collision.renamedTo !== undefined).length,
		0,
	);
	process.stdout.write(
		`Guide fences: ${totals.fenceCount} across ${totals.guideCount} guides (excluded ${totals.excludedCount} non-ts fences).\n`,
	);
	process.stdout.write(`  tsx fences: ${totals.tsxFenceCount} (compiled clean: ${totals.tsxClean})\n`);
	process.stdout.write(`  skipped (illustrative): ${totals.skipped}\n`);
	process.stdout.write(`  compiled clean: ${totals.clean}\n`);
	process.stdout.write(`  with diagnostics: ${totals.diagnostics}\n`);
	process.stdout.write(
		`  unclassifiable: ${totals.unclassifiable} (fragment ${totals.byStatus.fragment}, parse ${totals.byStatus.parse}, stitch-conflict ${
			totals.byStatus["stitch-conflict"]
		})\n`,
	);
	process.stdout.write(
		`  collision warnings: ${collisionCount} (renamed ${renamedCollisionCount}, unresolved ${
			collisionCount - renamedCollisionCount
		})\n`,
	);
	process.stdout.write(
		`  guides restarting context: ${totals.restartedGuides}; guides with unclassifiable fences: ${withUnclassifiable.length}\n`,
	);
	process.stdout.write(
		`Guides with diagnostics (${withDiagnostics.length}):${withDiagnostics.length === 0 ? " none" : ""}\n`,
	);
	for (const entry of withDiagnostics) {
		const flagged = entry.fences.filter((fence) => fence.status === "diagnostics");
		const count = flagged.reduce((sum, fence) => sum + fence.diagnostics.length, 0);
		process.stdout.write(`  - ${entry.extracted.relative} (${count} diagnostic(s) in ${flagged.length} fence(s))\n`);
	}
	process.stdout.write(`Report written to ${REPORT_PATH}\n`);
	if (withDiagnostics.length > 0) {
		process.exitCode = 1;
	}
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
	main();
}

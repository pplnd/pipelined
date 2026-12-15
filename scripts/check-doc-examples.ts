import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

// Compiles every fenced `@example` block in the public core and react sources.
//
// JSDoc renders in editor hover and in the API reference, but no fixture gate compiles it.
// Examples are real user scenarios, so domain identifiers are stubbed through a few
// declaration rounds while library symbols must resolve against the real source barrel: a
// misspelled member, broken signature, or wrong inferred-type claim fails the gate.

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const STUBBABLE_VALUE = new Set(["TS2304", "TS2552", "TS2580", "TS2591"]);
const STUBBABLE_TYPE = new Set(["TS2749"]);
const MAX_STUB_ROUNDS = 4;

export interface ExampleFile {
	readonly source: string;
	readonly code: string;
	readonly extension: "ts" | "tsx";
}

const ROOT_EXPORTS = new Map<string, Set<string>>();

const stripDecorations = (doc: string): string =>
	doc.replace(/^\s*\/\*\*|\*\/\s*$/gu, "").split("\n").map((line) => line.replace(/^\s*\* ?/u, "")).join("\n");

function hasJsx(code: string): boolean {
	// A closing tag, a self-closing tag, or an opening tag with a prop assignment. Generic type
	// argument lists such as `Machine.block<PayingState | FaultState, ...>` stay TypeScript.
	return /<\/[A-Za-z]|<[A-Za-z][\w]*(?:\s+[A-Za-z-]+\s*=|\s*\/?>)/u.test(code);
}

function collectSources(directory: string, files: string[] = []): string[] {
	if (!fs.existsSync(directory)) {
		return files;
	}
	for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
		const full = path.join(directory, entry.name);
		if (entry.isDirectory()) {
			if (entry.name === "__tests__" || entry.name === "__bench__" || entry.name === "internal") {
				continue;
			}
			collectSources(full, files);
		} else if (entry.name.endsWith(".ts") && !entry.name.endsWith(".d.ts") && entry.name !== "index.ts") {
			files.push(full);
		}
	}
	return files;
}

/** Every fenced `@example` block in the shipped core and react sources. */
export function collectJsDocExamples(root: string): ExampleFile[] {
	const examples: ExampleFile[] = [];
	for (const sourceDir of ["packages/core/src", "packages/react/src"] as const) {
		for (const file of collectSources(path.join(root, sourceDir))) {
			const source = fs.readFileSync(file, "utf8");
			for (const match of source.matchAll(/\/\*\*(?<doc>[\s\S]*?)\*\//gu)) {
				const body = stripDecorations(match[0]);
				for (const tag of body.matchAll(/@example\b(?<example>[\s\S]*?)(?=\n@\w[^\n]*|$)/gu)) {
					const fence = tag.groups?.example?.match(/```(?:ts|tsx)?\n(?<code>[\s\S]*?)```/u);
					if (!fence?.groups?.code) {
						continue;
					}
					let code = fence.groups.code.trimEnd();
					if (!/from\s+["'](?:@pplnd\/core|@pplnd\/react)["']/u.test(code)) {
						// JSDoc examples show a pipeline body without import lines; bind every library
						// name they mention to the package that exports it.
						const lines: string[] = [];
						for (const [exportingPackage, exports] of ROOT_EXPORTS) {
							const used = new Set<string>();
							for (const name of code.matchAll(/\b(?<name>[A-Za-z_$][A-Za-z0-9_$]*)\b/gu)) {
								const identifierName = name.groups?.name;
								if (identifierName !== undefined && exports.has(identifierName)) {
									used.add(identifierName);
								}
							}
							if (used.size > 0) {
								lines.push(`import { ${[...used].sort().join(", ")} } from "${exportingPackage}";`);
							}
						}
						if (lines.length > 0) {
							code = `${lines.join("\n")}\n${code}`;
						}
					}
					const relative = path.relative(root, file);
					examples.push({ source: relative, code, extension: hasJsx(code) ? "tsx" : "ts" });
				}
			}
		}
	}
	return examples;
}

function readRootExports(root: string, sourceEntry: string, packageName: string): Set<string> {
	const exports = new Set<string>();
	const file = path.join(root, sourceEntry);
	if (!fs.existsSync(file)) {
		return exports;
	}
	// Re-export barrels name the public modules; the exported type/value names match module names.
	const text = fs.readFileSync(file, "utf8");
	const dir = path.dirname(file);
	const collectDeclarations = (target: string): void => {
		const source = fs.readFileSync(target, "utf8");
		for (const decl of source.matchAll(
			/^export\s+(?:declare\s+)?(?:const|type|function|namespace|interface|class)\s+(?<name>[A-Za-z_$][\w$]*)/gmu,
		)) {
			const declared = decl.groups?.name;
			if (declared !== undefined) {
				exports.add(declared);
			}
		}
	};
	const visitBarrel = (directory: string): void => {
		const barrel = path.join(directory, "index.ts");
		if (!fs.existsSync(barrel)) {
			return;
		}
		const barrelText = fs.readFileSync(barrel, "utf8");
		for (const match of barrelText.matchAll(/export \* from "(?<target>[^"]+)"/gu)) {
			const base = path.resolve(directory, match.groups?.target ?? "");
			if (fs.existsSync(`${base}.ts`)) {
				collectDeclarations(`${base}.ts`);
			} else if (fs.existsSync(path.join(base, "index.ts"))) {
				visitBarrel(base);
			}
		}
	};
	for (const match of text.matchAll(/export \* from "(?<target>[^"]+)"/gu)) {
		const base = path.resolve(dir, match.groups?.target ?? "");
		if (fs.existsSync(`${base}.ts`)) {
			collectDeclarations(`${base}.ts`);
		} else if (fs.existsSync(path.join(base, "index.ts"))) {
			visitBarrel(base);
		}
	}
	ROOT_EXPORTS.set(packageName, exports);
	return exports;
}

interface Diagnostic {
	readonly file: string;
	readonly line: number;
	readonly column: number;
	readonly code: string;
	readonly message: string;
}

type TscRun = { readonly diagnostics: Diagnostic[]; };

export function runTsc(configPath: string, cwd: string): TscRun {
	const tsc = path.join(ROOT, "node_modules/typescript/bin/tsc");
	let output = "";
	let status = 0;
	let spawnFailure: string | undefined;
	try {
		execFileSync(process.execPath, [tsc, "-p", configPath, "--pretty", "false"], {
			cwd,
			encoding: "utf8",
			stdio: "pipe",
		});
	} catch (error) {
		const failure = error as {
			readonly status?: number;
			readonly code?: string;
			readonly stdout?: string;
			readonly stderr?: string;
			readonly message?: string;
		};
		status = failure.status ?? 1;
		output = `${failure.stdout ?? ""}${failure.stderr ?? ""}`;
		if (failure.code !== undefined || (failure.status === undefined && output.trim() === "")) {
			spawnFailure = `tsc could not run: ${failure.message ?? String(error)}`;
		}
	}
	const diagnostics: Diagnostic[] = [];
	const positionedLines = new Set<number>();
	const lines = output.split(/\r?\n/u);
	for (const [index, line] of lines.entries()) {
		const match = /^(?<file>.+?)\((?<line>\d+),(?<column>\d+)\): error (?<code>TS\d+): (?<message>.*)$/u.exec(line);
		if (match?.groups?.file && match.groups.code && match.groups.message) {
			diagnostics.push({
				file: path.resolve(cwd, match.groups.file),
				line: Number(match.groups.line),
				column: Number(match.groups.column),
				code: match.groups.code,
				message: match.groups.message,
			});
			positionedLines.add(index);
		}
	}
	// A failure without a file position is still a failure: never let the gate report clean
	// because its own compiler invocation broke.
	for (const [index, line] of lines.entries()) {
		if (positionedLines.has(index)) {
			continue;
		}
		const match = /^(?<location>[^:]*):? ?(?<category>error|message) (?<code>TS\d+): (?<message>.*)$/u.exec(line);
		if (match?.groups?.code && match.groups.message) {
			diagnostics.push({ file: configPath, line: 1, column: 1, code: match.groups.code, message: match.groups.message });
		}
	}
	if (diagnostics.length === 0 && status !== 0) {
		diagnostics.push({
			file: configPath,
			line: 1,
			column: 1,
			code: "TS0000",
			message: spawnFailure
				?? `tsc exited with status ${status} without a diagnostic${output.trim() === "" ? "" : `: ${output.trim()}`}`,
		});
	} else if (spawnFailure !== undefined) {
		diagnostics.push({ file: configPath, line: 1, column: 1, code: "TS0000", message: spawnFailure });
	}
	return { diagnostics };
}

interface Token {
	readonly kind: "ident" | "punct" | "literal";
	readonly value: string;
	readonly line: number;
	readonly column: number;
	readonly endLine: number;
	readonly endColumn: number;
}

interface StatementNode {
	readonly ownTokens: readonly number[];
	readonly children: readonly StatementNode[];
	readonly declared: ReadonlySet<string>;
	related: boolean;
}

const IDENT_START = /[A-Za-z_$]/u;
const IDENT_PART = /[\w$]/u;
const STATEMENT_START_WORDS = new Set([
	"const",
	"let",
	"var",
	"function",
	"class",
	"interface",
	"type",
	"return",
	"if",
	"for",
	"while",
	"switch",
	"try",
	"throw",
	"export",
	"import",
	"async",
	"await",
	"declare",
	"enum",
]);
const CONTINUATION_KEYWORDS = new Set([
	"else",
	"catch",
	"finally",
	"while",
	"extends",
	"implements",
	"as",
	"satisfies",
	"in",
	"instanceof",
	"of",
]);
const CONTINUATION_PUNCT = new Set([
	",",
	".",
	"(",
	"[",
	"=",
	"?",
	":",
	"+",
	"-",
	"*",
	"/",
	"%",
	"&",
	"|",
	"^",
	"!",
	"~",
	"<",
	">",
]);

function createLocator(source: string): (offset: number) => { readonly line: number; readonly column: number; } {
	const lineStarts: number[] = [0];
	for (let i = 0; i < source.length; i++) {
		if (source[i] === "\n") {
			lineStarts.push(i + 1);
		}
	}
	return (offset: number) => {
		let low = 0;
		let high = lineStarts.length - 1;
		let found = 0;
		while (low <= high) {
			const mid = (low + high) >> 1;
			if (lineStarts[mid]! <= offset) {
				found = mid;
				low = mid + 1;
			} else {
				high = mid - 1;
			}
		}
		return { line: found + 1, column: offset - lineStarts[found]! + 1 };
	};
}

function tokenize(source: string): Token[] {
	const tokens: Token[] = [];
	const { length } = source;
	const locate = createLocator(source);
	const pushToken = (kind: Token["kind"], start: number, end: number, value?: string): void => {
		const startPos = locate(start);
		const endPos = locate(Math.max(start, end - 1));
		tokens.push({
			kind,
			value: value ?? source.slice(start, end),
			line: startPos.line,
			column: startPos.column,
			endLine: endPos.line,
			endColumn: endPos.column,
		});
	};
	const scanLineComment = (start: number): number => {
		let cursor = start + 2;
		while (cursor < length && source[cursor] !== "\n") {
			cursor++;
		}
		return cursor;
	};
	const scanBlockComment = (start: number): number => {
		let cursor = start + 2;
		while (cursor < length) {
			if (source[cursor] === "*" && source[cursor + 1] === "/") {
				return cursor + 2;
			}
			cursor++;
		}
		return length;
	};
	const scanString = (start: number, quote: string): number => {
		let cursor = start + 1;
		while (cursor < length) {
			const ch = source[cursor]!;
			if (ch === "\\") {
				cursor += 2;
				continue;
			}
			cursor++;
			if (ch === quote) {
				return cursor;
			}
		}
		return length;
	};
	const scanTemplate = (start: number): number => {
		let cursor = start + 1;
		while (cursor < length) {
			const ch = source[cursor]!;
			if (ch === "\\") {
				cursor += 2;
				continue;
			}
			if (ch === "`") {
				return cursor + 1;
			}
			if (ch === "$" && source[cursor + 1] === "{") {
				cursor += 2;
				let depth = 1;
				while (cursor < length && depth > 0) {
					const inner = source[cursor]!;
					if (inner === "{") {
						depth++;
						cursor++;
						continue;
					}
					if (inner === "}") {
						depth--;
						cursor++;
						continue;
					}
					if (inner === '"' || inner === "'") {
						cursor = scanString(cursor, inner);
						continue;
					}
					if (inner === "`") {
						cursor = scanTemplate(cursor);
						continue;
					}
					if (inner === "/" && source[cursor + 1] === "/") {
						cursor = scanLineComment(cursor);
						continue;
					}
					if (inner === "/" && source[cursor + 1] === "*") {
						cursor = scanBlockComment(cursor);
						continue;
					}
					cursor++;
				}
				continue;
			}
			cursor++;
		}
		return length;
	};
	const canStartRegex = (): boolean => {
		const prev = tokens[tokens.length - 1];
		if (prev === undefined) {
			return true;
		}
		if (prev.kind === "ident") {
			return !["return", "case", "throw", "typeof", "delete", "void", "in", "of", "new", "yield", "await"].includes(
				prev.value,
			);
		}
		if (prev.kind === "punct") {
			return ![")", "]", "}"].includes(prev.value);
		}
		return false;
	};
	let index = 0;
	while (index < length) {
		const ch = source[index]!;
		const next = source[index + 1];
		if (/\s/u.test(ch)) {
			index++;
			continue;
		}
		if (ch === "/" && next === "/") {
			index = scanLineComment(index);
			continue;
		}
		if (ch === "/" && next === "*") {
			index = scanBlockComment(index);
			continue;
		}
		if (ch === '"' || ch === "'") {
			const start = index;
			index = scanString(index, ch);
			pushToken("literal", start, index);
			continue;
		}
		if (ch === "`") {
			const start = index;
			index = scanTemplate(index);
			pushToken("literal", start, index, "`template`");
			continue;
		}
		if (ch === "/" && canStartRegex()) {
			const start = index;
			index++;
			let inClass = false;
			while (index < length) {
				const c = source[index]!;
				if (c === "\\") {
					index += 2;
					continue;
				}
				if (c === "[") {
					inClass = true;
					index++;
					continue;
				}
				if (c === "]") {
					inClass = false;
					index++;
					continue;
				}
				if (c === "/" && !inClass) {
					index++;
					break;
				}
				if (c === "\n") {
					break;
				}
				index++;
			}
			pushToken("literal", start, Math.min(index, length), "/regex/");
			continue;
		}
		if (IDENT_START.test(ch)) {
			const start = index;
			while (index < length && IDENT_PART.test(source[index]!)) {
				index++;
			}
			pushToken("ident", start, index);
			continue;
		}
		if (/[0-9]/u.test(ch)) {
			const start = index;
			while (index < length && /[\w.]/u.test(source[index]!)) {
				index++;
			}
			pushToken("literal", start, index);
			continue;
		}
		const start = index;
		index++;
		pushToken("punct", start, index);
	}
	tokens.sort((left, right) => left.line - right.line || left.column - right.column);
	return tokens;
}

const canEndStatement = (token: Token): boolean => {
	if (token.kind === "literal") {
		return true;
	}
	if (token.kind === "ident") {
		return !STATEMENT_START_WORDS.has(token.value) && !CONTINUATION_KEYWORDS.has(token.value);
	}
	return token.value === ")" || token.value === "]" || token.value === "}";
};

const canStartStatement = (token: Token): boolean => {
	if (token.kind === "ident") {
		return !CONTINUATION_KEYWORDS.has(token.value);
	}
	return token.kind === "punct" && token.value === "{";
};

function collectDeclaredNames(tokens: readonly Token[], ownTokens: readonly number[]): Set<string> {
	const declared = new Set<string>();
	for (let position = 0; position < ownTokens.length; position++) {
		const token = tokens[ownTokens[position]!]!;
		if (token.kind !== "ident") {
			continue;
		}
		if (token.value === "const" || token.value === "let" || token.value === "var") {
			const nextIndex = ownTokens[position + 1];
			const next = nextIndex === undefined ? undefined : tokens[nextIndex]!;
			if (next?.kind === "ident") {
				declared.add(next.value);
			}
		} else if (token.value === "function" || token.value === "class") {
			const nextIndex = ownTokens[position + 1];
			const next = nextIndex === undefined ? undefined : tokens[nextIndex]!;
			if (next?.kind === "ident") {
				declared.add(next.value);
			}
		}
	}
	return declared;
}

function buildStatements(
	source: string,
): {
	readonly tokens: readonly Token[];
	readonly roots: readonly StatementNode[];
	readonly tokenOwners: readonly (StatementNode | undefined)[];
} {
	const tokens = tokenize(source);
	const tokenOwners: (StatementNode | undefined)[] = new Array(tokens.length);

	const parseRegion = (start: number, end: number): StatementNode[] => {
		const nodes: StatementNode[] = [];
		const splitStatements = (regionStart: number, regionEnd: number): Array<[number, number]> => {
			const ranges: Array<[number, number]> = [];
			let statementStart = regionStart;
			let paren = 0;
			let bracket = 0;
			let brace = 0;
			let index = regionStart;
			while (index < regionEnd) {
				const token = tokens[index]!;
				if (token.kind === "punct") {
					if (token.value === "(") {
						paren++;
					} else if (token.value === ")") {
						paren = Math.max(0, paren - 1);
					} else if (token.value === "[") {
						bracket++;
					} else if (token.value === "]") {
						bracket = Math.max(0, bracket - 1);
					} else if (token.value === "{") {
						brace++;
					} else if (token.value === "}") {
						brace = Math.max(0, brace - 1);
					}
				}
				const atTop = paren === 0 && bracket === 0 && brace === 0;
				let endsStatement = false;
				if (atTop) {
					if (token.kind === "punct" && token.value === ";") {
						endsStatement = true;
					} else if (token.kind === "punct" && token.value === "}") {
						const next = tokens[index + 1];
						const continues = next !== undefined
							&& next.line === token.endLine
							&& (next.kind === "ident"
								? ["else", "catch", "finally", "while"].includes(next.value)
								: CONTINUATION_PUNCT.has(next.value));
						endsStatement = !continues;
					} else if (index + 1 < regionEnd) {
						const next = tokens[index + 1]!;
						endsStatement = next.line > token.endLine && canEndStatement(token) && canStartStatement(next);
					}
				}
				if (endsStatement) {
					let statementEnd = index + 1;
					if (token.kind === "punct" && token.value === "}" && tokens[statementEnd]?.value === ";") {
						statementEnd++;
					}
					ranges.push([statementStart, statementEnd]);
					statementStart = statementEnd;
					index = statementEnd;
					continue;
				}
				index++;
			}
			if (statementStart < regionEnd) {
				ranges.push([statementStart, regionEnd]);
			}
			return ranges;
		};

		const buildNode = (rangeStart: number, rangeEnd: number): StatementNode => {
			const ownTokens: number[] = [];
			const children: StatementNode[] = [];
			let index = rangeStart;
			while (index < rangeEnd) {
				const token = tokens[index]!;
				const previous = index > rangeStart ? tokens[index - 1]! : undefined;
				const beforePrevious = index > rangeStart + 1 ? tokens[index - 2]! : undefined;
				const headerWords = ownTokens.some((tokenIndex) => {
					const { value } = tokens[tokenIndex]!;
					return value === "function" || value === "class";
				});
				const opensBlock = token.kind === "punct" && token.value === "{"
					&& (previous !== undefined
						&& (previous.value === ")" || previous.value === "else"
							|| previous.value === "try" || previous.value === "finally" || previous.value === "do"
							|| (previous.value === ">" && beforePrevious?.value === "=")
							|| headerWords));
				if (opensBlock) {
					let depth = 0;
					let closeIndex = rangeEnd - 1;
					for (let scan = index; scan < rangeEnd; scan++) {
						const candidate = tokens[scan]!;
						if (candidate.kind !== "punct") {
							continue;
						}
						if (candidate.value === "{") {
							depth++;
						} else if (candidate.value === "}") {
							depth--;
							if (depth === 0) {
								closeIndex = scan;
								break;
							}
						}
					}
					ownTokens.push(index);
					if (closeIndex > index + 1) {
						for (const child of parseRegion(index + 1, closeIndex)) {
							children.push(child);
						}
					}
					if (closeIndex < rangeEnd) {
						ownTokens.push(closeIndex);
					}
					index = closeIndex + 1;
					continue;
				}
				ownTokens.push(index);
				index++;
			}
			const node: StatementNode = {
				ownTokens,
				children,
				declared: collectDeclaredNames(tokens, ownTokens),
				related: false,
			};
			for (const tokenIndex of ownTokens) {
				if (tokenOwners[tokenIndex] === undefined) {
					tokenOwners[tokenIndex] = node;
				}
			}
			return node;
		};

		for (const [rangeStart, rangeEnd] of splitStatements(start, end)) {
			nodes.push(buildNode(rangeStart, rangeEnd));
		}
		return nodes;
	};

	const roots = parseRegion(0, tokens.length);
	return { tokens, roots, tokenOwners };
}

function nodeOwnName(node: StatementNode, tokens: readonly Token[], names: ReadonlySet<string>): boolean {
	for (const tokenIndex of node.ownTokens) {
		const token = tokens[tokenIndex]!;
		if (token.kind === "ident" && names.has(token.value)) {
			return true;
		}
	}
	return false;
}

function markRelated(node: StatementNode, tokens: readonly Token[], names: Set<string>, inherited: boolean): boolean {
	const related = inherited || node.related || nodeOwnName(node, tokens, names);
	let changed = node.related !== related;
	node.related = related;
	if (related) {
		for (const declared of node.declared) {
			if (!names.has(declared)) {
				names.add(declared);
				changed = true;
			}
		}
	}
	for (const child of node.children) {
		if (markRelated(child, tokens, names, related)) {
			changed = true;
		}
	}
	return changed;
}

function findDiagnosticToken(tokens: readonly Token[], line: number, column: number): number | undefined {
	let low = 0;
	let high = tokens.length - 1;
	let candidate = -1;
	while (low <= high) {
		const mid = (low + high) >> 1;
		const token = tokens[mid]!;
		if (token.line < line || (token.line === line && token.column <= column)) {
			candidate = mid;
			low = mid + 1;
		} else {
			high = mid - 1;
		}
	}
	for (let offset = 0; offset <= 4 && candidate - offset >= 0; offset++) {
		const index = candidate - offset;
		const token = tokens[index]!;
		if (token.line > line || (token.line === line && token.column > column)) {
			continue;
		}
		if (token.endLine > line || (token.endLine === line && token.endColumn >= column)) {
			return index;
		}
		if (token.line < line) {
			return index;
		}
	}
	return candidate >= 0 ? candidate : undefined;
}

/** Compiles the examples, stubbing domain identifiers until only real errors remain. */
export function compileDocExamples(root: string, examples: readonly ExampleFile[]): Diagnostic[] {
	if (examples.length === 0) {
		return [];
	}
	// Same temp location convention as check-doc-snippets: inside the react package's cache so
	// React JSX and node types resolve by walking up.
	const cacheRoot = path.join(root, "packages/react/node_modules/.cache");
	fs.mkdirSync(cacheRoot, { recursive: true });
	const tempDirectory = fs.mkdtempSync(path.join(cacheRoot, "doc-examples-"));
	try {
		const files: string[] = [];
		for (const [index, example] of examples.entries()) {
			const fileName = `example-${String(index + 1).padStart(3, "0")}.${example.extension}`;
			fs.writeFileSync(path.join(tempDirectory, fileName), `// ${example.source}\nexport {};\n${example.code}\n`, "utf8");
			files.push(fileName);
		}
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
					"@pplnd/core": [toConfigPath(path.join(root, "packages/core/src/index.ts"))],
					"@pplnd/react": [toConfigPath(path.join(root, "packages/react/src/index.ts"))],
				},
				skipLibCheck: true,
				strict: true,
				target: "ES2022",
				typeRoots: [
					toConfigPath(path.join(root, "node_modules/@types")),
					toConfigPath(path.join(root, "packages/react/node_modules/@types")),
				],
				types: ["node", "react"],
			},
			include: files,
		};
		const configPath = path.join(tempDirectory, "tsconfig.json");
		fs.writeFileSync(configPath, JSON.stringify(tsconfig, null, 2), "utf8");

		const knownExports = new Set<string>([...ROOT_EXPORTS.values()].flatMap((set) => [...set]));
		const stubbedFiles = new Map<string, Set<string>>();
		let lastRun: TscRun = { diagnostics: [] };
		for (let round = 0; round < MAX_STUB_ROUNDS; round++) {
			lastRun = runTsc(configPath, tempDirectory);
			const { diagnostics } = lastRun;
			const stubs = new Map<string, { values: Set<string>; types: Set<string>; }>();
			for (const diagnostic of diagnostics) {
				const match = /'(?<name>[^']+)'/u.exec(diagnostic.message);
				const name = match?.groups?.name;
				if (!name || knownExports.has(name) || !/^[A-Za-z_$][\w$]*$/u.test(name)) {
					continue;
				}
				const isType = STUBBABLE_TYPE.has(diagnostic.code);
				if (!STUBBABLE_VALUE.has(diagnostic.code) && !isType) {
					continue;
				}
				const entry = stubs.get(diagnostic.file) ?? { values: new Set<string>(), types: new Set<string>() };
				(isType ? entry.types : entry.values).add(name);
				stubs.set(diagnostic.file, entry);
			}
			if (stubs.size === 0) {
				break;
			}
			for (const [file, entry] of stubs) {
				const declarations = [
					...[...entry.values].map((name) => `declare var ${name}: any;`),
					...[...entry.types].map((name) => `type ${name} = any;`),
				].join("\n");
				fs.appendFileSync(file, `\n${declarations}\n`, "utf8");
				const names = stubbedFiles.get(file) ?? new Set<string>();
				for (const name of [...entry.values, ...entry.types]) {
					names.add(name);
				}
				stubbedFiles.set(file, names);
			}
		}
		const relatedAttribution = new Map<
			string,
			{ readonly tokens: readonly Token[]; readonly tokenOwners: readonly (StatementNode | undefined)[]; }
		>();
		for (const [file, stubNames] of stubbedFiles) {
			const source = fs.readFileSync(file, "utf8");
			const { tokens, roots, tokenOwners } = buildStatements(source);
			const names = new Set<string>(stubNames);
			let changed = true;
			while (changed) {
				changed = false;
				for (const topNode of roots) {
					if (markRelated(topNode, tokens, names, false)) {
						changed = true;
					}
				}
			}
			relatedAttribution.set(
				file,
				{ tokens, tokenOwners } as {
					readonly tokens: readonly Token[];
					readonly tokenOwners: readonly (StatementNode | undefined)[];
				},
			);
		}
		return lastRun.diagnostics.filter((diagnostic) => {
			if (diagnostic.code === "TS0000") {
				return true;
			}
			const stubbed = stubbedFiles.has(diagnostic.file);
			if (!stubbed) {
				return true;
			}
			const cascade =
				(diagnostic.code === "TS18046" || diagnostic.code === "TS2339"
					|| diagnostic.code === "TS2345" || diagnostic.code === "TS2322" || diagnostic.code === "TS2571")
					&& /unknown|never|void/u.test(diagnostic.message)
				|| diagnostic.code === "TS7006"
				|| (diagnostic.code === "TS2344" && /'States' does not satisfy/u.test(diagnostic.message));
			if (!cascade) {
				return true;
			}
			const attribution = relatedAttribution.get(diagnostic.file);
			if (attribution === undefined) {
				return true;
			}
			const tokenIndex = findDiagnosticToken(attribution.tokens, diagnostic.line, diagnostic.column);
			if (tokenIndex === undefined) {
				return true;
			}
			const owner = attribution.tokenOwners[tokenIndex];
			return owner === undefined || !owner.related;
		});
	} finally {
		fs.rmSync(tempDirectory, { recursive: true, force: true });
	}
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
	readRootExports(ROOT, "packages/core/src/index.ts", "@pplnd/core");
	readRootExports(ROOT, "packages/react/src/index.ts", "@pplnd/react");
	const examples = collectJsDocExamples(ROOT);
	const diagnostics = compileDocExamples(ROOT, examples);
	if (diagnostics.length > 0) {
		for (const diagnostic of diagnostics) {
			process.stderr.write(
				`${path.relative(ROOT, diagnostic.file)}:${diagnostic.line}: ${diagnostic.code} ${diagnostic.message}\n`,
			);
		}
		process.stderr.write(`Doc examples: ${diagnostics.length} error(s) across ${examples.length} examples.\n`);
		process.exitCode = 1;
	} else {
		process.stdout.write(`Doc examples: ${examples.length} compiled.\n`);
	}
}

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
		const match = /^(?<file>.+?)\((?<line>\d+),\d+\): error (?<code>TS\d+): (?<message>.*)$/u.exec(line);
		if (match?.groups?.file && match.groups.code && match.groups.message) {
			diagnostics.push({
				file: path.resolve(cwd, match.groups.file),
				line: Number(match.groups.line),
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
			diagnostics.push({ file: configPath, line: 1, code: match.groups.code, message: match.groups.message });
		}
	}
	if (diagnostics.length === 0 && status !== 0) {
		diagnostics.push({
			file: configPath,
			line: 1,
			code: "TS0000",
			message: spawnFailure
				?? `tsc exited with status ${status} without a diagnostic${output.trim() === "" ? "" : `: ${output.trim()}`}`,
		});
	} else if (spawnFailure !== undefined) {
		diagnostics.push({ file: configPath, line: 1, code: "TS0000", message: spawnFailure });
	}
	return { diagnostics };
}

interface StatementRange {
	readonly start: number;
	readonly end: number;
	readonly text: string;
	readonly declared: readonly string[];
}

const CONTINUATION_END = /(?:=>|=|\(|\[|\{|,|\.|\?|:|&&|\|\||\?\?|[+\-*/%<>&|^])$/u;
const CONTINUATION_START = /^[.)\]}?:,]/u;

/** Splits example source into top-level statements with line ranges, for stub attribution. */
function statementRanges(source: string): StatementRange[] {
	const lines = source.split(/\r?\n/u);
	const ranges: StatementRange[] = [];
	let startLine = 0;
	let depth = 0;
	let inBlockComment = false;
	const pushRange = (endLine: number): void => {
		if (endLine < startLine) {
			return;
		}
		const text = lines.slice(startLine, endLine + 1).join("\n");
		const declared: string[] = [];
		const declaration = /^(?:export\s+)?(?:const|let|var)\s+(?<name>[A-Za-z_$][\w$]*)/u.exec(text.trimStart());
		if (declaration?.groups?.name) {
			declared.push(declaration.groups.name);
		}
		const functionDeclaration = /^(?:export\s+)?(?:async\s+)?(?:function|class)\s+(?<name>[A-Za-z_$][\w$]*)/u.exec(
			text.trimStart(),
		);
		if (functionDeclaration?.groups?.name) {
			declared.push(functionDeclaration.groups.name);
		}
		const destructured = /^(?:export\s+)?(?:const|let|var)\s*[[{](?<names>[^\]=]+)[\]}]*\s*=/u.exec(text.trimStart());
		if (destructured?.groups?.names) {
			for (const name of destructured.groups.names.matchAll(/[A-Za-z_$][\w$]*/gu)) {
				declared.push(name[0]);
			}
		}
		ranges.push({ start: startLine + 1, end: endLine + 1, text, declared });
	};
	const lineContent = (line: string): string => {
		let stripped = "";
		let i = 0;
		let quote: string | null = null;
		while (i < line.length) {
			const ch = line[i]!;
			const next = line[i + 1];
			if (inBlockComment) {
				if (ch === "*" && next === "/") {
					inBlockComment = false;
					i += 2;
					continue;
				}
				i++;
				continue;
			}
			if (quote !== null) {
				if (ch === "\\") {
					i += 2;
					continue;
				}
				if (ch === quote) {
					quote = null;
				}
				i++;
				continue;
			}
			if (ch === "/" && next === "*") {
				inBlockComment = true;
				i += 2;
				continue;
			}
			if (ch === "/" && next === "/") {
				break;
			}
			if (ch === '"' || ch === "'" || ch === "`") {
				quote = ch;
				i++;
				continue;
			}
			stripped += ch;
			i++;
		}
		return stripped;
	};
	const lineStartsStatement = (index: number): boolean => {
		const line = lines[index]?.trimStart() ?? "";
		return /^(?:export\s+)?(?:const|let|var|function|class|interface|type|import|return|if|for|while|switch|try|throw|await|async)\b/u
			.test(line);
	};
	const lineEndsStatement = (line: string): boolean => {
		const trimmed = line.trimEnd();
		return trimmed.endsWith(";") || trimmed.endsWith("}") || trimmed.endsWith(")") || trimmed.endsWith("]");
	};
	for (let index = 0; index < lines.length; index++) {
		const raw = lines[index]!;
		const line = lineContent(raw);
		for (const ch of line) {
			if (ch === "(" || ch === "[" || ch === "{") {
				depth++;
			} else if (ch === ")" || ch === "]" || ch === "}") {
				depth = Math.max(0, depth - 1);
			}
		}
		const nextLine = lines[index + 1]?.trimStart() ?? "";
		const shouldEnd = depth === 0
			&& (raw.trim().length === 0
				|| lineEndsStatement(line)
				|| (index + 1 < lines.length && raw.trim().length > 0
					&& !CONTINUATION_END.test(line.trimEnd())
					&& !CONTINUATION_START.test(nextLine)
					&& (lineStartsStatement(index + 1)
						|| (!lineStartsStatement(index + 1) && !CONTINUATION_END.test(raw.trimEnd()) && raw.trim().length > 0))));
		if (shouldEnd) {
			if (raw.trim().length === 0) {
				pushRange(index - 1);
				startLine = index + 1;
			} else {
				pushRange(index);
				startLine = index + 1;
			}
		}
	}
	if (startLine < lines.length) {
		pushRange(lines.length - 1);
	}
	return ranges;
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
		const relatedStatements = new Map<string, StatementRange[]>();
		for (const [file, stubNames] of stubbedFiles) {
			const source = fs.readFileSync(file, "utf8");
			const ranges = statementRanges(source);
			const names = new Set<string>(stubNames);
			let changed = true;
			while (changed) {
				changed = false;
				for (const range of ranges) {
					if (range.text.includes("declare var ") || range.text.includes("declare type ")) {
						continue;
					}
					const matches = [...names].some((name) =>
						new RegExp(`\\b${name.replace(/\$/gu, "\\$")}\\b`, "u").test(range.text)
					);
					if (!matches) {
						continue;
					}
					for (const declared of range.declared) {
						if (!names.has(declared)) {
							names.add(declared);
							changed = true;
						}
					}
				}
			}
			relatedStatements.set(
				file,
				ranges.filter((range) =>
					[...names].some((name) => new RegExp(`\\b${name.replace(/\$/gu, "\\$")}\\b`, "u").test(range.text))
				),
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
			const ranges = relatedStatements.get(diagnostic.file) ?? [];
			return !ranges.some((range) => diagnostic.line >= range.start && diagnostic.line <= range.end);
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

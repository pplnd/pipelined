import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

import { domainDeclarations } from "./doc-example-domains.ts";

// Only explicitly listed application names may be supplied by the verifier.
// All diagnostics from the resulting examples are reported.
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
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
	for (const match of text.matchAll(/export \{ (?<name>\w+) \} from /gu)) {
		exports.add(match.groups!.name);
	}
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

/** Compile each example in isolation, including only its own domain declarations. */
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

		const first = runTsc(configPath, tempDirectory);
		const byFile = new Map(files.map((file, index) => [path.join(tempDirectory, file), examples[index]]));
		const declarations = new Map<string, Set<string>>();
		for (const diagnostic of first.diagnostics) {
			if (diagnostic.code !== "TS2304" && diagnostic.code !== "TS2552") { continue; }
			const name = /'(?<name>[^']+)'/u.exec(diagnostic.message)?.groups?.name;
			const example = byFile.get(diagnostic.file);
			if (!name || !example) { continue; }
			const moduleName = path.parse(example.source).name;
			const scope = domainDeclarations[moduleName];
			if (!scope || !Object.hasOwn(scope, name)) { continue; }
			const entries = declarations.get(diagnostic.file) ?? new Set<string>();
			entries.add(scope[name]);
			declarations.set(diagnostic.file, entries);
		}
		if (declarations.size === 0) { return first.diagnostics; }
		for (const [file, entries] of declarations) {
			fs.appendFileSync(file, `\nimport type * as Core from "@pplnd/core";\n${[...entries].join("\n")}\n`, "utf8");
		}
		return runTsc(configPath, tempDirectory).diagnostics;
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

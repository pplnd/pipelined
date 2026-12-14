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
		} else if (entry.name.endsWith(".ts") && entry.name !== "index.ts") {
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

function runTsc(configPath: string, cwd: string): Diagnostic[] {
	const tsc = path.join(ROOT, "node_modules/typescript/bin/tsc");
	let output = "";
	try {
		execFileSync(process.execPath, [tsc, "-p", configPath, "--pretty", "false"], {
			cwd,
			encoding: "utf8",
			stdio: "pipe",
		});
	} catch (error) {
		const failure = error as { readonly stdout?: string; readonly stderr?: string; };
		output = `${failure.stdout ?? ""}${failure.stderr ?? ""}`;
	}
	const diagnostics: Diagnostic[] = [];
	for (const line of output.split(/\r?\n/u)) {
		const match = /^(?<file>.+?)\((?<line>\d+),\d+\): error (?<code>TS\d+): (?<message>.*)$/u.exec(line);
		if (match?.groups?.file && match.groups.code && match.groups.message) {
			diagnostics.push({
				file: path.resolve(cwd, match.groups.file),
				line: Number(match.groups.line),
				code: match.groups.code,
				message: match.groups.message,
			});
		}
	}
	return diagnostics;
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
		for (let round = 0; round < MAX_STUB_ROUNDS; round++) {
			const diagnostics = runTsc(configPath, tempDirectory);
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
				const current = fs.readFileSync(file, "utf8");
				const marker = "export {};\n";
				const index = current.indexOf(marker);
				fs.writeFileSync(
					file,
					`${current.slice(0, index + marker.length)}${declarations}\n${current.slice(index + marker.length)}`,
					"utf8",
				);
			}
		}
		return runTsc(configPath, tempDirectory).filter((diagnostic) => {
			// Domain identifiers are stubbed as `any`, so generic callbacks infer unknown/never
			// and property reads on those stub-derived values fail. Drop that cascade class;
			// syntax errors, unresolved library names, wrong arities, and member misses stay.
			const stubCascade = /unknown|never|void/u.test(diagnostic.message)
				&& (diagnostic.code === "TS18046" || diagnostic.code === "TS2339" || diagnostic.code === "TS2345"
					|| diagnostic.code === "TS2322" || diagnostic.code === "TS2571");
			// Callback parameters over stubbed domain values infer implicit any; a callback
			// whose input is a real library type infers its parameters and never reports TS7006.
			const stubImplicitAny = diagnostic.code === "TS7006";
			// A generic constraint written against a stubbed domain type fails before its real
			// shape matters (e.g. `<States extends AnyMachineState>`).
			const stubGenericConstraint = diagnostic.code === "TS2344" && /'States' does not satisfy/u.test(diagnostic.message);
			return !stubCascade && !stubImplicitAny && !stubGenericConstraint;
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

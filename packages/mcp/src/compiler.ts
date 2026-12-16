import { execFile } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { promisify } from "node:util";
import type { Workspace } from "./workspace.ts";

const run = promisify(execFile);
const maxOutput = 256 * 1024;
const timeLimit = 15_000;

export interface Diagnostic {
	readonly category: string;
	readonly code: string;
	readonly line?: number;
	readonly column?: number;
	readonly message: string;
}

export function diagnostics(output: string): Diagnostic[] {
	const parsed: Diagnostic[] = [];
	for (const line of output.trimEnd().split(/\r?\n/u)) {
		const match =
			/^(?:(?<file>.+)\((?<line>\d+),(?<column>\d+)\): )?(?<category>error|warning|message) (?<code>TS\d+): (?<message>.*)$/u
				.exec(line)?.groups;
		if (match?.category && match.code && match.message) {
			parsed.push({
				category: match.category,
				code: match.code,
				message: match.message,
				...(match.line && match.column ? { line: Number(match.line), column: Number(match.column) } : {}),
			});
			continue;
		}
		const previous = parsed.at(-1);
		if (previous && line.startsWith(" ")) {
			parsed[parsed.length - 1] = { ...previous, message: `${previous.message}\n${line}` };
		}
	}
	return parsed;
}

/**
 * Strictness flags the fixture inherits from the workspace tsconfig. Module settings, path
 * aliases, and plugin transformers stay package-only: the fixture resolves the installed packages
 * itself, and a half-inherited alias map would look authoritative while being wrong. The strict
 * family follows the flag's own semantics — an explicit member overrides what `strict` implies.
 */
const strictFamilyKeys = [
	"alwaysStrict",
	"noImplicitAny",
	"noImplicitThis",
	"strictBindCallApply",
	"strictFunctionTypes",
	"strictPropertyInitialization",
	"strictNullChecks",
	"useUnknownInCatchVariables",
] as const;

const inheritedKeys = [
	...strictFamilyKeys,
	"exactOptionalPropertyTypes",
	"noFallthroughCasesInSwitch",
	"noImplicitOverride",
	"noPropertyAccessFromIndexSignature",
	"noUncheckedIndexedAccess",
	"lib",
	"strict",
	"target",
] as const;

export function inheritedCompilerOptions(
	source: Readonly<Record<string, unknown>> | undefined,
): Record<string, unknown> {
	const strict = typeof source?.strict === "boolean" ? source.strict : true;
	const effective: Record<string, unknown> = {
		...Object.fromEntries(strictFamilyKeys.map((key) => [key, strict])),
		exactOptionalPropertyTypes: false,
		noFallthroughCasesInSwitch: false,
		noImplicitOverride: false,
		noPropertyAccessFromIndexSignature: false,
		noUncheckedIndexedAccess: false,
		lib: ["ESNext", "DOM"],
		strict,
		target: "ES2022",
	};
	if (source) {
		for (const key of inheritedKeys) {
			if (key in source) {
				effective[key] = source[key];
			}
		}
	}
	return effective;
}

function compilerStopped(): {
	readonly ok: false;
	readonly diagnostics: never[];
	readonly error: { readonly code: string; readonly message: string; };
} {
	return {
		ok: false,
		diagnostics: [],
		error: { code: "compiler_failed", message: "TypeScript stopped before reporting diagnostics." },
	};
}

export async function checkSnippet(
	workspace: Workspace,
	code: string,
	language: "ts" | "tsx",
	inferExports: boolean,
	signal?: AbortSignal,
) {
	const { compiler } = workspace;
	if (!compiler) {
		return {
			ok: false,
			diagnostics: [],
			error: { code: "compiler_unavailable", message: "TypeScript is not installed in the configured workspace." },
		};
	}
	const bin = compiler.bin?.tsc;
	if (!bin) {
		return {
			ok: false,
			diagnostics: [],
			error: { code: "compiler_unavailable", message: "The installed TypeScript package declares no `tsc` entry point." },
		};
	}
	const directory = await mkdtemp(join(tmpdir(), "pplnd-mcp-check-"));
	try {
		const paths: Record<string, string[]> = {};
		await mkdir(join(directory, "node_modules", "@pplnd"), { recursive: true });
		for (const [name, target] of workspace.installed) {
			const link = join(directory, "node_modules", name);
			await symlink(target.directory, link, "junction");
			paths[name] = [relative(directory, link).replaceAll("\\", "/").replace(/^(?!\.)/u, "./")];
		}
		if (workspace.nodeTypes) {
			await mkdir(dirname(join(directory, "node_modules", "@types", "node")), { recursive: true });
			await symlink(workspace.nodeTypes, join(directory, "node_modules", "@types", "node"), "junction");
		}
		const jsx = language === "tsx";
		if (jsx) {
			for (const [name, target] of workspace.types) {
				await mkdir(dirname(join(directory, "node_modules", name)), { recursive: true });
				await symlink(target, join(directory, "node_modules", name), "junction");
			}
		}
		const filename = jsx ? "snippet.tsx" : "snippet.ts";
		const options = inheritedCompilerOptions(workspace.tsconfig);
		await writeFile(join(directory, filename), code);
		await writeFile(join(directory, "package.json"), '{"type":"module"}\n');
		await writeFile(
			join(directory, "tsconfig.json"),
			JSON.stringify({
				files: [filename],
				compilerOptions: {
					...options,
					rootDir: ".",
					module: "ESNext",
					moduleResolution: "bundler",
					jsx: jsx ? "react-jsx" : "preserve",
					types: workspace.nodeTypes ? ["node"] : [],
					paths,
				},
			}),
		);
		const tsc = join(compiler.directory, bin);
		const args = [tsc, "-p", "tsconfig.json", "--pretty", "false"];
		const env = { ...process.env, NODE_OPTIONS: "" };
		const check = async (
			flags: readonly string[],
		): Promise<
			{ readonly diagnostics: Diagnostic[]; readonly ok: true; } | {
				readonly diagnostics: Diagnostic[];
				readonly ok: false;
			} | {
				readonly diagnostics: never[];
				readonly ok: false;
				readonly error: { readonly code: string; readonly message: string; };
			}
		> => {
			try {
				await run(process.execPath, [...args, ...flags], {
					cwd: directory,
					env,
					signal,
					timeout: timeLimit,
					maxBuffer: maxOutput,
				});
				return { diagnostics: [], ok: true };
			} catch (error) {
				if (signal?.aborted) {
					return {
						ok: false,
						diagnostics: [],
						error: { code: "compiler_cancelled", message: "The client cancelled the compiler check." },
					};
				}
				// The time limit kills the child. Its output is incomplete by definition, so it is
				// not reported as a diagnostic list.
				const failure = error as { readonly stdout?: unknown; readonly killed?: boolean; };
				if (failure.killed === true) {
					return {
						ok: false,
						diagnostics: [],
						error: { code: "compiler_timeout", message: "TypeScript exceeded the check time limit." },
					};
				}
				// A non-zero exit reports diagnostics on stdout; a spawn failure or a signal reports none.
				const parsed = diagnostics(String(failure.stdout));
				if (parsed.length === 0) {
					return compilerStopped();
				}
				return { diagnostics: parsed, ok: false };
			}
		};
		const result = await check(["--noEmit"]);
		const context: Record<string, unknown> = {
			compilerVersion: compiler.version,
			context: "package-only",
			compilerOptions: options,
			compilerOptionsSource: workspace.tsconfig ? "tsconfig.json" : "defaults",
		};
		const hints: string[] = [];
		if (!workspace.nodeTypes) {
			context.nodeTypes = "unavailable";
			hints.push("No @types/node package was found in this workspace, so Node globals such as process report TS2591.");
		}
		if (jsx && !workspace.types.has("@types/react")) {
			context.jsxTypes = "unavailable";
			hints.push(
				"JSX type-checking is limited: no @types/react package was found in this workspace, so JSX elements report TS7026. Install react and @types/react, or check the component logic in a .ts snippet.",
			);
		}
		if (hints.length > 0) {
			context.hint = hints.join(" ");
		}
		if (!result.ok || !inferExports) {
			return { ...context, ...result };
		}
		const inferred = await check(["--declaration", "--emitDeclarationOnly", "--outDir", "types"]);
		if (!inferred.ok) {
			return {
				...context,
				...result,
				inferenceDiagnostics: inferred.diagnostics,
				...("error" in inferred ? { inferenceError: inferred.error } : {}),
			};
		}
		const inferredExports = await readFile(join(directory, "types", "snippet.d.ts"), "utf8");
		return { ...context, ...result, inferredExports: inferredExports.slice(0, maxOutput) };
	} finally {
		await rm(directory, { force: true, recursive: true });
	}
}

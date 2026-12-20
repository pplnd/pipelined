import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

type FenceLanguage = "ts" | "tsx";

// Recipes are real user scenarios, so each one is kept as a compiled fixture in
// scripts/doc-fixtures/. This script asserts every fence of the recipe's declared
// language appears verbatim in the fixture (imports and blank lines excepted)
// and type-checks the fixtures against the library source.
export const DOC_FIXTURES: ReadonlyArray<
	{ readonly fixture: string; readonly docs: string; readonly language?: FenceLanguage; }
> = [
	{ fixture: "quickstart.ts", docs: "docs/src/content/docs/basics/quickstart.mdx" },
	{ fixture: "dependency-graph.ts", docs: "docs/src/content/docs/recipes/dependency-graph.md" },
	{ fixture: "events-and-state.ts", docs: "docs/src/content/docs/recipes/events-and-state.md" },
	{ fixture: "field-validation.ts", docs: "docs/src/content/docs/recipes/field-validation.md" },
	{ fixture: "request-lifecycle.ts", docs: "docs/src/content/docs/recipes/request-lifecycle.md" },
	{ fixture: "react-use-actor.tsx", docs: "docs/src/content/docs/guides/use-actor.md", language: "tsx" },
	{ fixture: "react-use-event-bus.tsx", docs: "docs/src/content/docs/guides/use-event-bus.md", language: "tsx" },
	{ fixture: "react-use-load.tsx", docs: "docs/src/content/docs/guides/use-load.md", language: "tsx" },
	{ fixture: "react-use-machine.tsx", docs: "docs/src/content/docs/guides/use-machine.md", language: "tsx" },
	{ fixture: "react-use-op.tsx", docs: "docs/src/content/docs/guides/use-op.md", language: "tsx" },
	{ fixture: "react-use-op-poll.tsx", docs: "docs/src/content/docs/guides/use-op-poll.md", language: "tsx" },
	{ fixture: "react-use-resource.tsx", docs: "docs/src/content/docs/guides/use-resource.md", language: "tsx" },
];

function extractTsBlocks(
	markdown: string,
	source: string,
	language: FenceLanguage = "ts",
): Array<{ readonly line: number; readonly code: string; }> {
	const fenceStart = new RegExp(`^\\s*\`{3}\\s*${language}(?:\\s+\\S+)?\\s*$`, "u");
	const blocks: Array<{ readonly line: number; readonly code: string; }> = [];
	const lines = markdown.split(/\r?\n/u);
	let inFence = false;
	let startLine = 0;
	let buffer: string[] = [];
	for (const [index, line] of lines.entries()) {
		if (!inFence) {
			if (fenceStart.test(line)) {
				inFence = true;
				startLine = index + 2;
				buffer = [];
			}
			continue;
		}
		if (line.trim().startsWith("```")) {
			blocks.push({ line: startLine, code: buffer.join("\n") });
			inFence = false;
			buffer = [];
			continue;
		}
		buffer.push(line);
	}
	if (inFence) {
		throw new Error(`Unterminated ${language} fence in ${source}`);
	}
	return blocks;
}

// Code appears in a recipe's markdown fence and in the fixture with independent
// line wrapping and indentation, so matching collapses whitespace runs entirely:
// the check is about the token stream, not the layout. The block is first
// formatted with the repo's TypeScript dprint config, because the markdown
// formatter styles fence contents differently from the TypeScript formatter.
function formatBlock(root: string, code: string, language: FenceLanguage = "ts"): string {
	const dprintBin = path.join(root, "node_modules/.bin/dprint");
	return execFileSync(dprintBin, ["fmt", "--stdin", `recipe-block.${language}`], {
		input: code,
		encoding: "utf8",
		stdio: ["pipe", "pipe", "pipe"],
	});
}

function normalize(text: string): string {
	// The markdown and TypeScript dprint configs disagree on semicolons in
	// single-line type members; semicolons carry no matching information.
	return text.split(/\r?\n/u).map((line) => line.trim()).filter((line) => line.length > 0).filter((line) =>
		!line.startsWith("import ") && !/^export \{/u.test(line)
	).map((line) => line.replace(/^export (?=(?:const|type|function)\b)/u, "")).join(" ").replace(/\s+/gu, " ").replace(
		/,\s*\)/gu,
		")",
	) // trailing commas: the ts config preserves them, the md config strips them
		.replace(/\(\s+/gu, "(").replace(/\s+\)/gu, ")") // multi-line call formatting vs single-line
		.replaceAll(";", "");
}

function checkFenceMatch(root: string): number {
	let matched = 0;
	for (const recipe of DOC_FIXTURES) {
		const docsPath = path.join(root, recipe.docs);
		const fixturePath = path.join(root, "scripts/doc-fixtures", recipe.fixture);
		const language = recipe.language ?? "ts";
		const fixtureBody = normalize(fs.readFileSync(fixturePath, "utf8"));
		const blocks = extractTsBlocks(fs.readFileSync(docsPath, "utf8"), recipe.docs, language);
		for (const block of blocks) {
			const body = normalize(formatBlock(root, block.code, language));
			if (body.length === 0 || fixtureBody.includes(body)) {
				matched += 1;
				continue;
			}
			const snippetHead = body.slice(0, 120);
			throw new Error(
				`Recipe block not found in fixture ${recipe.fixture} (${recipe.docs}:${block.line}):\n  ${snippetHead}`,
			);
		}
	}
	return matched;
}

function compileFixtures(root: string, coreEntry: string): void {
	const tempDirectory = fs.mkdtempSync(path.join(os.tmpdir(), "pipelined-doc-fixtures-"));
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
				"@pplnd/core": [toConfigPath(coreEntry)],
				"@pplnd/react": [toConfigPath(path.join(root, "packages/react/src/index.ts"))],
				react: [toConfigPath(path.join(root, "packages/react/node_modules/@types/react/index.d.ts"))],
				"react/jsx-runtime": [toConfigPath(path.join(root, "packages/react/node_modules/@types/react/jsx-runtime.d.ts"))],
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
		files: DOC_FIXTURES.map((recipe) => toConfigPath(path.join(root, "scripts/doc-fixtures", recipe.fixture))),
	};
	const configPath = path.join(tempDirectory, "tsconfig.json");
	try {
		fs.writeFileSync(configPath, JSON.stringify(tsconfig, null, 2), "utf8");
		const tsc = path.join(root, "node_modules/typescript/bin/tsc");
		execFileSync(process.execPath, [tsc, "-p", configPath], { cwd: root, encoding: "utf8", stdio: "pipe" });
	} catch (error) {
		const failure = error as { stdout?: string; stderr?: string; message?: string; };
		const output = [failure.stdout, failure.stderr, failure.message].filter(Boolean).join("\n");
		throw new Error(`Recipe fixtures failed to compile:\n${output}`, { cause: error });
	} finally {
		fs.rmSync(tempDirectory, { recursive: true, force: true });
	}
}

export function verifyDocFixtures(root: string, coreEntry = path.join(root, "packages/core/src/index.ts")): number {
	const matched = checkFenceMatch(root);
	compileFixtures(root, coreEntry);
	return matched;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
	const root = process.cwd();
	try {
		const matched = verifyDocFixtures(root);
		console.log(`Doc fixtures: ${DOC_FIXTURES.length} compiled, ${matched} recipe blocks matched.`);
	} catch (error) {
		console.error(error instanceof Error ? error.message : String(error));
		process.exitCode = 1;
	}
}

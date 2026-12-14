import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

/**
 * Verifies that no declaration file was emitted into a source tree.
 *
 * The packages ship their declarations from `dist`, so a `.d.ts` next to a `.ts` source is a build
 * artifact that leaked into the working tree. It appears when a compile runs with `declaration`
 * enabled and no `outDir`: the compiler writes each declaration next to the file it describes.
 * For the examples, which resolve `@pplnd/core` to the library source, that lands inside
 * `packages/core/src` rather than inside the example.
 *
 * The check fails on those files instead of ignoring them. A leaked declaration shadows the
 * source file for anything that resolves it, and it hides the command that produced it.
 */

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PREFIX = "[check-stray-declarations]";

/** Directories that hold no source, and so hold no leaked declaration. */
const IGNORED_DIRECTORIES = new Set(["node_modules", "dist", "coverage", ".astro", ".git"]);

/** The trees that hold sources: every package, every example, and the documentation sources. */
const SOURCE_ROOTS = ["packages", "examples", "docs/src"];

/** The declaration files found under one directory, depth first. */
const findDeclarations = (directory: string): string[] => {
	const found: string[] = [];
	for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
		const entryPath = path.join(directory, entry.name);
		if (entry.isDirectory()) {
			if (!IGNORED_DIRECTORIES.has(entry.name)) {
				found.push(...findDeclarations(entryPath));
			}
			continue;
		}
		if (entry.isFile() && entry.name.endsWith(".d.ts")) {
			found.push(entryPath);
		}
	}
	return found;
};

const roots = SOURCE_ROOTS.map((root) => path.join(ROOT, root)).filter((root) => fs.existsSync(root));

const stray = roots.flatMap((root) => findDeclarations(root)).map((file) => path.relative(ROOT, file)).sort();

if (stray.length > 0) {
	for (const file of stray) {
		process.stderr.write(`${PREFIX} ${file} is a declaration file in a source tree\n`);
	}
	process.stderr.write(
		`${PREFIX} remove them, then find the compile that produced them: a compiler with "declaration" enabled and no "outDir" writes declarations next to the files they describe\n`,
	);
	process.exitCode = 1;
} else {
	process.stdout.write(`${PREFIX} no declaration files in source trees\n`);
}

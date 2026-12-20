// Emits the markdown counterparts of every content-collection page into
// docs/dist: `guides/result.md` next to `guides/result/index.html`. The
// sources are the authored markdown itself — frontmatter lifted into a real
// `#` heading, MDX components converted to their markdown equivalents — not
// HTML scraped back into text, so agents receive the same deterministic
// markdown the site was built from. pplnd#30 (option C).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { toMarkdown } from "../src/lib/doc-markdown.ts";

const docsRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const contentRoot = path.join(docsRoot, "src/content/docs");
const distRoot = path.join(docsRoot, "dist");

if (!fs.existsSync(distRoot)) {
	console.error("docs/dist is missing; run the Astro build before emitting markdown.");
	process.exit(1);
}

function collectSources(directory: string, files: string[] = []): string[] {
	for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
		const full = path.join(directory, entry.name);
		if (entry.isDirectory()) {
			collectSources(full, files);
		} else if (/\.mdx?$/u.test(entry.name)) {
			files.push(full);
		}
	}
	return files;
}

const sources = collectSources(contentRoot);
let emitted = 0;
const problems: string[] = [];

for (const source of sources) {
	// Astro's content-layer slugifies ids to lowercase; the typedoc-generated
	// sources are CamelCase on disk. Derive the URL from the LOWERCASED path —
	// a case-insensitive local filesystem hides the mismatch, CI (Linux) and
	// the Workers assets manifest do not.
	const relative = path.relative(contentRoot, source).replace(/\.(?:md|mdx)$/iu, "").toLowerCase();
	const isSectionRoot = /(?:^|\/)index$/u.test(relative);
	const markdownRelative = isSectionRoot ? relative.replace(/(?:^|\/)index$/u, "") : relative;
	const markdownPath = path.join(distRoot, `${markdownRelative}.md`);
	const pagePath = path.join(distRoot, markdownRelative, "index.html");
	// Every emitted .md must mirror a built page; a mismatch means the URL
	// mapping diverged from the Astro build and the alternate links would lie.
	if (!fs.existsSync(pagePath)) {
		problems.push(`no built page for markdown counterpart: ${markdownRelative}.md`);
		continue;
	}
	const text = fs.readFileSync(source, "utf8");
	fs.writeFileSync(markdownPath, toMarkdown({ id: relative, text }), "utf8");
	emitted += 1;
}

if (problems.length > 0) {
	for (const problem of problems) {
		console.error(problem);
	}
	process.exit(1);
}

console.log(`Doc markdown: ${emitted} files emitted.`);

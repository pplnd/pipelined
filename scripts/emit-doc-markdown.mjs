// Emits the markdown counterparts of every content-collection page into
// docs/dist: `guides/result.md` next to `guides/result/index.html`. The
// sources are the authored markdown itself — frontmatter and MDX imports
// stripped — not HTML scraped back into text, so agents receive the same
// deterministic markdown the site was built from. pplnd#30 (option C).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const docsRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "docs");
const contentRoot = path.join(docsRoot, "src/content/docs");
const distRoot = path.join(docsRoot, "dist");

if (!fs.existsSync(distRoot)) {
	console.error("docs/dist is missing; run the Astro build before emitting markdown.");
	process.exit(1);
}

function collectSources(directory, files) {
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

function toMarkdown(source) {
	let text = fs.readFileSync(source, "utf8");
	// YAML frontmatter carries build metadata, not content.
	text = text.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/u, "");
	// MDX import/export statements are build wiring; the prose stands alone.
	text = text.replace(/^import\s[^\n]*\n/gmu, "").replace(/^export\s[^\n]*\n/gmu, "");
	return `${text.replace(/^\n+/u, "").trimEnd()}\n`;
}

const sources = collectSources(contentRoot, []);
let emitted = 0;
const problems = [];

for (const source of sources) {
	const relative = path.relative(contentRoot, source).replace(/\.(?:md|mdx)$/iu, "");
	// `guides/result.md` builds to `guides/result/index.html` and emits as
	// `guides/result.md`; an `index.md` source builds to `<section>/index.html`
	// (Astro normalizes its id to the bare section) and emits as `<section>.md`
	// — the same URL the layout's alternate link advertises.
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
	fs.writeFileSync(markdownPath, toMarkdown(source), "utf8");
	emitted += 1;
}

if (problems.length > 0) {
	for (const problem of problems) {
		console.error(problem);
	}
	process.exit(1);
}

console.log(`Doc markdown: ${emitted} files emitted.`);

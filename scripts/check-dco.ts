#!/usr/bin/env node
// Verifies the Developer Certificate of Origin (DCO 1.1) on every commit in a pull request.
//
// Each non-merge commit must carry a "Signed-off-by" trailer whose email matches the commit
// author email. Bot accounts are exempt because automated dependency bumps and similar commits
// cannot certify the DCO.
import { execFileSync } from "node:child_process";
import process from "node:process";

const base = process.argv[2] ?? "origin/main";

function git(...args: readonly string[]): string {
	return execFileSync("git", args, { encoding: "utf8" });
}

function field(sha: string, format: string): string {
	return git("show", "-s", `--format=${format}`, sha).trim();
}

// Resolve the commit list up front so a missing base ref fails the gate instead of passing empty.
const commits = git("rev-list", "--no-merges", `${base}..HEAD`).split("\n").filter((sha) => sha.length > 0);

const unsigned: string[] = [];

for (const sha of commits) {
	const author = field(sha, "%an");
	const authorEmail = field(sha, "%ae");
	const subject = field(sha, "%s");

	if (author.endsWith("[bot]")) {
		continue;
	}

	const message = field(sha, "%B");
	const signed = message.split("\n").some((line) => {
		if (!line.startsWith("Signed-off-by:")) {
			return false;
		}
		const email = line.replace(/^[^<]*</u, "").replace(/>.*$/u, "");
		return email.toLowerCase() === authorEmail.toLowerCase();
	});

	if (!signed) {
		unsigned.push(`${sha} ("${subject}") lacks a Signed-off-by trailer matching <${authorEmail}>.`);
	}
}

if (unsigned.length > 0) {
	for (const failure of unsigned) {
		console.error(`::error::${failure}`);
	}
	console.error("");
	console.error("Every commit must certify the Developer Certificate of Origin (DCO 1.1).");
	console.error("Add a matching Signed-off-by trailer to each commit and force-push the branch:");
	console.error("");
	console.error(`  git rebase --signoff ${base}`);
	console.error("  git push --force-with-lease");
	console.error("");
	console.error('Use "git commit -s" for future commits.');
	process.exit(1);
}

console.log(`DCO check passed: ${commits.length} commit(s) signed off.`);

#!/usr/bin/env node
// Bumps every published package to the next release version, runs the full PR gate, commits the
// change with a GPG signature and DCO sign-off, and creates the matching v-prefixed tag.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { emitKeypressEvents } from "node:readline";
import * as readline from "node:readline/promises";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PREFIX = "[release]";
const SEMVER = /^(?<major>\d+)\.(?<minor>\d+)\.(?<patch>\d+)(?:-(?<prerelease>[0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/u;
const BUMP_KINDS = ["patch", "minor", "major"] as const;

type BumpKind = (typeof BUMP_KINDS)[number];

interface Manifest {
	readonly file: string;
	readonly name: string;
	readonly source: string;
	readonly version: string;
}

interface ParsedVersion {
	readonly major: number;
	readonly minor: number;
	readonly patch: number;
	readonly prerelease: string | null;
}

interface KeypressEvent {
	readonly name?: string | undefined;
	readonly ctrl?: boolean | undefined;
}

interface MenuOption {
	readonly label: string;
	readonly version: string | undefined;
}

function fail(message: string): never {
	process.stderr.write(`${PREFIX} ${message}\n`);
	process.exit(1);
}

const git = (...args: readonly string[]): string => execFileSync("git", args, { cwd: ROOT, encoding: "utf8" }).trim();

const parseVersion = (version: string): ParsedVersion | undefined => {
	const groups = SEMVER.exec(version)?.groups;
	if (groups === undefined) {
		return undefined;
	}
	const { major, minor, patch, prerelease } = groups;
	if (major === undefined || minor === undefined || patch === undefined) {
		return undefined;
	}
	return { major: Number(major), minor: Number(minor), patch: Number(patch), prerelease: prerelease ?? null };
};

const compareVersions = (left: ParsedVersion, right: ParsedVersion): number => {
	for (const part of ["major", "minor", "patch"] as const) {
		if (left[part] !== right[part]) {
			return left[part] < right[part] ? -1 : 1;
		}
	}
	if (left.prerelease === right.prerelease) {
		return 0;
	}
	if (left.prerelease === null) {
		return 1;
	}
	if (right.prerelease === null) {
		return -1;
	}
	return left.prerelease < right.prerelease ? -1 : 1;
};

const bumpVersion = (current: ParsedVersion, kind: BumpKind): string => {
	if (kind === "major") {
		return `${current.major + 1}.0.0`;
	}
	if (kind === "minor") {
		return `${current.major}.${current.minor + 1}.0`;
	}
	if (current.prerelease !== null) {
		return `${current.major}.${current.minor}.${current.patch}`;
	}
	return `${current.major}.${current.minor}.${current.patch + 1}`;
};

const readManifests = (): Manifest[] => {
	const manifests: Manifest[] = [];
	const packages = path.join(ROOT, "packages");
	const entries = fs.readdirSync(packages, { withFileTypes: true }).sort((left, right) =>
		left.name.localeCompare(right.name)
	);
	for (const entry of entries) {
		if (!entry.isDirectory()) {
			continue;
		}
		const file = `packages/${entry.name}/package.json`;
		const filePath = path.join(ROOT, file);
		if (!fs.existsSync(filePath)) {
			continue;
		}
		const source = fs.readFileSync(filePath, "utf8");
		const parsed = JSON.parse(source) as {
			readonly name?: string;
			readonly version?: string;
			readonly private?: boolean;
		};
		if (parsed.private === true) {
			continue;
		}
		const { name, version } = parsed;
		if (name === undefined || version === undefined) {
			fail(`${file} is missing name or version.`);
		}
		manifests.push({ file, name, source, version });
	}
	return manifests;
};

const ask = async (question: string): Promise<string> => {
	const cli = readline.createInterface({ input: process.stdin, output: process.stdout });
	try {
		return await cli.question(question);
	} finally {
		cli.close();
	}
};

const selectVersion = (options: readonly MenuOption[], current: string): Promise<MenuOption | undefined> => {
	const stream = process.stdin;
	const output = process.stdout;
	emitKeypressEvents(stream);
	return new Promise((resolve) => {
		let index = 0;
		let renderedLines = 0;
		const render = (): void => {
			if (renderedLines > 0) {
				output.write(`\x1b[${renderedLines}A\x1b[0J`);
			}
			const lines = [
				`${PREFIX} current version: ${current}`,
				`${PREFIX} select the next version (Up/Down, Enter):`,
				...options.map((option, optionIndex) => {
					const marker = optionIndex === index ? ">" : " ";
					return `  ${marker} ${option.label.padEnd(7)} ${option.version ?? "enter a version"}`;
				}),
			];
			output.write(`${lines.join("\n")}\n`);
			renderedLines = lines.length;
		};
		let onKeypress = (_text: string, _key: KeypressEvent): void => {};
		const finish = (selected: number | undefined): void => {
			stream.off("keypress", onKeypress);
			if (stream.isTTY) {
				stream.setRawMode(false);
			}
			stream.pause();
			output.write("\x1b[?25h");
			resolve(selected === undefined ? undefined : options[selected]);
		};
		onKeypress = (_text: string, key: KeypressEvent): void => {
			if ((key.ctrl === true && key.name === "c") || key.name === "escape") {
				finish(undefined);
				return;
			}
			if (key.name === "up" || key.name === "k") {
				index = (index + options.length - 1) % options.length;
				render();
				return;
			}
			if (key.name === "down" || key.name === "j") {
				index = (index + 1) % options.length;
				render();
				return;
			}
			if (key.name === "return" || key.name === "enter") {
				finish(index);
			}
		};
		output.write("\x1b[?25l");
		stream.setRawMode(true);
		stream.resume();
		stream.on("keypress", onKeypress);
		render();
	});
};

const validateTarget = (version: string, current: ParsedVersion, currentText: string): string => {
	const parsed = parseVersion(version);
	if (parsed === undefined) {
		fail(`"${version}" is not a valid release version.`);
	}
	if (compareVersions(parsed, current) <= 0) {
		fail(`"${version}" must be greater than the current version ${currentText}.`);
	}
	return version;
};

const promptForVersion = async (current: ParsedVersion, currentText: string): Promise<string> => {
	for (;;) {
		const answer = (await ask(`New version (current ${currentText}): `)).trim().replace(/^v/u, "");
		if (answer === "") {
			fail("cancelled.");
		}
		const parsed = parseVersion(answer);
		if (parsed === undefined) {
			process.stdout.write(`${PREFIX} "${answer}" is not a valid release version.\n`);
			continue;
		}
		if (compareVersions(parsed, current) <= 0) {
			process.stdout.write(`${PREFIX} "${answer}" must be greater than ${currentText}.\n`);
			continue;
		}
		return answer;
	}
};

const main = async (): Promise<void> => {
	if (git("status", "--porcelain") !== "") {
		fail("the working tree is not clean; commit or stash your changes before releasing.");
	}

	const manifests = readManifests();
	if (manifests.length === 0) {
		fail("no publishable package manifests found under packages/.");
	}
	const currentManifest = manifests.find((manifest) => manifest.name === "@pplnd/core") ?? manifests[0];
	if (currentManifest === undefined) {
		fail("no publishable package manifests found under packages/.");
	}
	const current = parseVersion(currentManifest.version);
	if (current === undefined) {
		fail(`${currentManifest.file} has an invalid version "${currentManifest.version}".`);
	}

	const [, , requested] = process.argv;
	let version: string;
	let interactive = false;
	if (requested === undefined) {
		if (!process.stdin.isTTY || !process.stdout.isTTY) {
			fail(
				"usage: pnpm release [patch|minor|major|<version>] (run without arguments in a terminal to pick interactively)",
			);
		}
		interactive = true;
		const options: MenuOption[] = BUMP_KINDS.map((kind) => ({ label: kind, version: bumpVersion(current, kind) }));
		options.push({ label: "custom", version: undefined });
		const selected = await selectVersion(options, currentManifest.version);
		if (selected === undefined) {
			process.stdout.write(`${PREFIX} cancelled.\n`);
			return;
		}
		version = selected.version === undefined
			? await promptForVersion(current, currentManifest.version)
			: validateTarget(selected.version, current, currentManifest.version);
	} else if ((BUMP_KINDS as readonly string[]).includes(requested)) {
		version = bumpVersion(current, requested as BumpKind);
	} else {
		version = validateTarget(requested.replace(/^v/u, ""), current, currentManifest.version);
	}

	const tag = `v${version}`;
	if (git("tag", "--list", tag) !== "") {
		fail(`tag ${tag} already exists.`);
	}

	if (interactive) {
		const packageList = manifests.map((manifest) => manifest.name).join(", ");
		process.stdout.write(`${PREFIX} ${currentManifest.version} -> ${version}\n`);
		process.stdout.write(`${PREFIX} will update ${packageList}, run pnpm check:pr, commit, and tag ${tag}.\n`);
		const answer = (await ask("Proceed? [Y/n] ")).trim().toLowerCase();
		if (answer !== "" && answer !== "y" && answer !== "yes") {
			process.stdout.write(`${PREFIX} cancelled.\n`);
			return;
		}
	}

	const versionLine = /^(?<prefix>\t"version":\s*)"[^"]*"/mu;
	const originals = new Map<string, string>();
	for (const manifest of manifests) {
		if (manifest.version === version) {
			process.stdout.write(`${PREFIX} ${manifest.name}: already ${version}\n`);
			continue;
		}
		const updated = manifest.source.replace(versionLine, `$<prefix>${JSON.stringify(version)}`);
		if (updated === manifest.source) {
			fail(`${manifest.file} has no top-level version field to update.`);
		}
		originals.set(manifest.file, manifest.source);
		fs.writeFileSync(path.join(ROOT, manifest.file), updated, "utf8");
		process.stdout.write(`${PREFIX} ${manifest.name}: ${manifest.version} -> ${version}\n`);
	}

	const restore = (): void => {
		for (const [file, source] of originals) {
			fs.writeFileSync(path.join(ROOT, file), source, "utf8");
		}
	};

	process.stdout.write(`${PREFIX} running pnpm check:pr\n`);
	try {
		execFileSync("pnpm", ["check:pr"], { cwd: ROOT, stdio: "inherit" });
	} catch {
		restore();
		fail("pnpm check:pr failed; reverted the package version changes.");
	}

	const files = [...originals.keys()];
	try {
		git("add", "--", ...files);
		git("commit", "--gpg-sign", "--signoff", "-m", `chore: ${tag}`);
	} catch {
		git("restore", "--staged", "--worktree", "--", ...files);
		fail("failed to commit the release; reverted the package version changes.");
	}

	try {
		git("tag", tag);
	} catch {
		fail(`committed the release, but failed to create tag ${tag}; create it manually.`);
	}

	process.stdout.write(`${tag} is ready for release! You can push the changes now.\n`);
};

await main();

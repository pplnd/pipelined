import path from "node:path";
import { expect, test } from "vitest";
import { planRelease } from "../../../../scripts/release-plan.ts";
import { compareVersions, isPrereleaseVersion, parseVersion } from "../../../../scripts/release-version.ts";

const version = (text: string) => {
	const parsed = parseVersion(text);
	if (parsed === undefined) {
		throw new Error(`invalid fixture version ${text}`);
	}
	return parsed;
};

test("releaseVersions: numeric prerelease identifiers compare numerically", () => {
	expect(compareVersions(version("1.0.0-rc.10"), version("1.0.0-rc.9"))).toBeGreaterThan(0);
	expect(compareVersions(version("1.0.0-rc.9"), version("1.0.0-rc.10"))).toBeLessThan(0);
	expect(compareVersions(version("1.0.0-rc.1"), version("1.0.0-rc.1"))).toBe(0);
	expect(compareVersions(version("1.0.0-alpha"), version("1.0.0-alpha.1"))).toBeLessThan(0);
	expect(compareVersions(version("1.0.0-1"), version("1.0.0-alpha"))).toBeLessThan(0);
	expect(compareVersions(version("1.0.0"), version("1.0.0-rc.10"))).toBeGreaterThan(0);
});

test("releaseVersions: malformed semver strings are rejected", () => {
	for (const invalid of ["1.2.3-a..b", "1.2.3-", "1.2.3+", "01.2.3", "1.2", "v1.2.3", "1.2.3-01", "1.2.3+build."]) {
		expect(parseVersion(invalid)).toBeUndefined();
	}

	expect(parseVersion("1.2.3-a.b-1+sha.abc")).toBeDefined();
});

test("releaseVersions: isPrereleaseVersion recognizes prerelease suffixes", () => {
	expect(isPrereleaseVersion("0.115.0-rc.1")).toBe(true);
	expect(isPrereleaseVersion("0.0.1-stage")).toBe(true);
	expect(isPrereleaseVersion("0.115.0")).toBe(false);
});

test("releasePlan: stable tags route all aligned packages to latest", () => {
	const plan = planRelease("v0.115.0", {
		core: { version: "0.115.0" },
		react: { version: "0.115.0" },
		mcp: { version: "0.115.0" },
	});

	expect(plan.errors).toStrictEqual([]);
	expect(plan.core).toStrictEqual({ version: "0.115.0", channel: "latest" });
	expect(plan.react).toStrictEqual({ version: "0.115.0", channel: "latest" });
	expect(plan.mcp).toStrictEqual({ version: "0.115.0", channel: "latest" });
});

test("releasePlan: a prerelease tag stages every package under stage", () => {
	const plan = planRelease("v0.115.0-rc.1", {
		core: { version: "0.115.0-rc.1" },
		react: { version: "0.115.0-rc.1" },
		mcp: { version: "0.115.0-rc.1" },
	});

	expect(plan.errors).toStrictEqual([]);
	expect(plan.core.channel).toBe("stage");
	expect(plan.react.channel).toBe("stage");
	expect(plan.mcp.channel).toBe("stage");
});

test("releasePlan: stage-history packages stay on stage during stable tags", () => {
	const plan = planRelease("v0.115.0", {
		core: { version: "0.115.0" },
		react: { version: "0.0.1-stage" },
		mcp: { version: "0.0.1-stage" },
	});

	expect(plan.errors).toStrictEqual([]);
	expect(plan.core.channel).toBe("latest");
	expect(plan.react.channel).toBe("stage");
	expect(plan.mcp.channel).toBe("stage");
});

test("releasePlan: reports mismatched versions and malformed tags", () => {
	const mismatched = planRelease("v0.115.0", {
		core: { version: "0.114.0" },
		react: { version: "0.113.0" },
		mcp: { version: "0.115.0" },
	});

	expect(mismatched.errors).toHaveLength(2);

	const malformed = planRelease("vnext", {
		core: { version: "next" },
		react: { version: "0.0.1-stage" },
		mcp: { version: "0.0.1-stage" },
	});

	expect(malformed.errors.some((error) => error.includes("not a valid semver"))).toBe(true);
});

test("releasePlan: reads the workspace manifests when run as a script", async () => {
	const { execFileSync } = await import("node:child_process");
	const fs = await import("node:fs");
	const os = await import("node:os");
	const root = path.resolve(__dirname, "../../../..");
	const workspaceVersion = JSON.parse(fs.readFileSync(path.join(root, "packages/core/package.json"), "utf8"))
		.version as string;
	const expectedChannel = workspaceVersion.includes("-") ? "stage" : "latest";
	const output = execFileSync(process.execPath, [path.join(root, "scripts/release-plan.ts")], {
		cwd: root,
		encoding: "utf8",
		env: { ...process.env, TAG: `v${workspaceVersion}` },
	});

	expect(output).toContain(`@pplnd/core@${workspaceVersion} -> ${expectedChannel}`);

	const fixture = fs.mkdtempSync(path.join(os.tmpdir(), "pplnd-release-plan-"));
	try {
		for (
			const [name, manifestVersion] of [["core", "0.114.1"], ["react", "0.0.1-stage"], ["mcp", "0.0.1-stage"]] as const
		) {
			fs.mkdirSync(path.join(fixture, "packages", name), { recursive: true });
			fs.writeFileSync(
				path.join(fixture, "packages", name, "package.json"),
				JSON.stringify({ name: `@pplnd/${name}`, version: manifestVersion }),
			);
		}
		const patchBump = execFileSync(process.execPath, [path.join(root, "scripts/release-plan.ts")], {
			cwd: root,
			encoding: "utf8",
			env: { ...process.env, TAG: "v0.114.1", RELEASE_ROOT: fixture },
		});

		expect(patchBump).toContain("@pplnd/core@0.114.1 -> latest");
		expect(patchBump).toContain("@pplnd/react@0.0.1-stage -> stage");

		for (const name of ["core", "react", "mcp"] as const) {
			fs.writeFileSync(
				path.join(fixture, "packages", name, "package.json"),
				JSON.stringify({ name: `@pplnd/${name}`, version: "0.114.1-rc.1" }),
			);
		}
		const prerelease = execFileSync(process.execPath, [path.join(root, "scripts/release-plan.ts")], {
			cwd: root,
			encoding: "utf8",
			env: { ...process.env, TAG: "v0.114.1-rc.1", RELEASE_ROOT: fixture },
		});

		expect(prerelease).toContain("@pplnd/core@0.114.1-rc.1 -> stage");
		expect(prerelease).toContain("@pplnd/react@0.114.1-rc.1 -> stage");
		expect(prerelease).toContain("@pplnd/mcp@0.114.1-rc.1 -> stage");
	} finally {
		fs.rmSync(fixture, { recursive: true, force: true });
	}
});

test("releasePlan: a planner from the workflow revision reads an older tag's manifests", async () => {
	const { execFileSync } = await import("node:child_process");
	const fs = await import("node:fs");
	const os = await import("node:os");
	const root = path.resolve(__dirname, "../../../..");
	const oldTag = fs.mkdtempSync(path.join(os.tmpdir(), "pplnd-old-tag-"));
	try {
		for (const name of ["core", "react", "mcp"] as const) {
			fs.mkdirSync(path.join(oldTag, "packages", name), { recursive: true });
			fs.writeFileSync(
				path.join(oldTag, "packages", name, "package.json"),
				JSON.stringify({ name: `@pplnd/${name}`, version: "0.114.0" }),
			);
		}
		const output = execFileSync(process.execPath, [path.join(root, "scripts/release-plan.ts")], {
			cwd: oldTag,
			encoding: "utf8",
			env: { ...process.env, TAG: "v0.114.0", RELEASE_ROOT: oldTag },
		});

		expect(output).toContain("@pplnd/core@0.114.0 -> latest");
	} finally {
		fs.rmSync(oldTag, { recursive: true, force: true });
	}
});

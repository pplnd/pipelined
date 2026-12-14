import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { isPrereleaseVersion, parseVersion } from "./release-version.ts";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PRE_RELEASE = "0.0.1-stage";

export interface ReleasePlanPackage {
	readonly version: string;
	readonly channel: "latest" | "stage";
}

export interface ReleasePlan {
	readonly core: ReleasePlanPackage;
	readonly react: ReleasePlanPackage;
	readonly mcp: ReleasePlanPackage;
	readonly errors: readonly string[];
}

const channelFor = (version: string, tag: string): "latest" | "stage" =>
	version === tag && !isPrereleaseVersion(tag) ? "latest" : "stage";

export function planRelease(
	tagInput: string,
	manifests: {
		readonly core: { readonly version: string; };
		readonly react: { readonly version: string; };
		readonly mcp: { readonly version: string; };
	},
): ReleasePlan {
	const tag = tagInput.replace(/^v/u, "");
	const errors: string[] = [];
	if (parseVersion(tag) === undefined) {
		errors.push(`the tag "${tagInput}" is not a valid semver version`);
	}
	if (manifests.core.version !== tag) {
		errors.push(`packages/core/package.json has version ${manifests.core.version}; the tag says ${tag}`);
	}
	for (const name of ["react", "mcp"] as const) {
		const { version } = manifests[name];
		if (version !== tag && version !== PRE_RELEASE) {
			errors.push(`packages/${name}/package.json has version ${version}; expected ${tag} or ${PRE_RELEASE}`);
		}
	}
	return {
		core: { version: manifests.core.version, channel: channelFor(manifests.core.version, tag) },
		react: { version: manifests.react.version, channel: channelFor(manifests.react.version, tag) },
		mcp: { version: manifests.mcp.version, channel: channelFor(manifests.mcp.version, tag) },
		errors,
	};
}

export const readManifestVersion = (root: string, file: string): { readonly version: string; } =>
	JSON.parse(fs.readFileSync(path.join(root, file), "utf8")) as { readonly version: string; };

export const readWorkspaceManifests = (root: string) => ({
	core: readManifestVersion(root, "packages/core/package.json"),
	react: readManifestVersion(root, "packages/react/package.json"),
	mcp: readManifestVersion(root, "packages/mcp/package.json"),
});

if (process.argv[1] === fileURLToPath(import.meta.url)) {
	const root = process.env.RELEASE_ROOT ?? ROOT;
	const tag = process.env.TAG ?? "";
	const plan = planRelease(tag, readWorkspaceManifests(root));
	if (plan.errors.length > 0) {
		for (const error of plan.errors) {
			process.stderr.write(`${error}\n`);
		}
		process.exit(1);
	}
	process.stdout.write(`@pplnd/core@${plan.core.version} -> ${plan.core.channel}\n`);
	process.stdout.write(`@pplnd/react@${plan.react.version} -> ${plan.react.channel}\n`);
	process.stdout.write(`@pplnd/mcp@${plan.mcp.version} -> ${plan.mcp.channel}\n`);
	if (process.env.GITHUB_OUTPUT !== undefined) {
		fs.appendFileSync(
			process.env.GITHUB_OUTPUT,
			`core_version=${plan.core.version}\ncore_channel=${plan.core.channel}\n`
				+ `react_channel=${plan.react.channel}\nreact_version=${plan.react.version}\n`
				+ `mcp_channel=${plan.mcp.channel}\nmcp_version=${plan.mcp.version}\n`,
		);
	}
}

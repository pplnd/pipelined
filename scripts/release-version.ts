const NUMERIC = "(?:0|[1-9]\\d*)";
const PRERELEASE_IDENTIFIER = "(?:0|[1-9]\\d*|\\d*[A-Za-z-][0-9A-Za-z-]*)";
const BUILD_IDENTIFIER = "[0-9A-Za-z-]+";
const SEMVER = new RegExp(
	`^(?<major>${NUMERIC})\\.(?<minor>${NUMERIC})\\.(?<patch>${NUMERIC})`
		+ `(?:-(?<prerelease>${PRERELEASE_IDENTIFIER}(?:\\.${PRERELEASE_IDENTIFIER})*))?`
		+ `(?:\\+(?<build>${BUILD_IDENTIFIER}(?:\\.${BUILD_IDENTIFIER})*))?$`,
	"u",
);

export interface PrereleaseIdentifier {
	readonly numeric: boolean;
	readonly value: string;
	readonly number: number;
}

export interface ParsedVersion {
	readonly major: number;
	readonly minor: number;
	readonly patch: number;
	readonly prerelease: readonly PrereleaseIdentifier[] | null;
}

export const parseVersion = (version: string): ParsedVersion | undefined => {
	const groups = SEMVER.exec(version)?.groups;
	if (groups === undefined) {
		return undefined;
	}
	const { major, minor, patch, prerelease } = groups;
	if (major === undefined || minor === undefined || patch === undefined) {
		return undefined;
	}
	return {
		major: Number(major),
		minor: Number(minor),
		patch: Number(patch),
		prerelease: prerelease === undefined ? null : prerelease.split(".").map((value) => {
			const numeric = /^\d+$/u.test(value);
			return { numeric, value, number: numeric ? Number(value) : 0 };
		}),
	};
};

export const compareVersions = (left: ParsedVersion, right: ParsedVersion): number => {
	for (const part of ["major", "minor", "patch"] as const) {
		if (left[part] !== right[part]) {
			return left[part] < right[part] ? -1 : 1;
		}
	}
	if (left.prerelease === null && right.prerelease === null) {
		return 0;
	}
	if (left.prerelease === null) {
		return 1;
	}
	if (right.prerelease === null) {
		return -1;
	}
	const len = Math.min(left.prerelease.length, right.prerelease.length);
	for (let i = 0; i < len; i++) {
		const a = left.prerelease[i];
		const b = right.prerelease[i];
		if (a === undefined || b === undefined) {
			break;
		}
		if (a.numeric && b.numeric) {
			if (a.number !== b.number) {
				return a.number < b.number ? -1 : 1;
			}
			continue;
		}
		if (a.numeric !== b.numeric) {
			return a.numeric ? -1 : 1;
		}
		if (a.value !== b.value) {
			return a.value < b.value ? -1 : 1;
		}
	}
	if (left.prerelease.length === right.prerelease.length) {
		return 0;
	}
	return left.prerelease.length < right.prerelease.length ? -1 : 1;
};

export const isPrereleaseVersion = (version: string): boolean => {
	const parsed = parseVersion(version);
	return parsed !== undefined && parsed.prerelease !== null;
};

export const corePackage = "@pplnd/core";
export const packageNames = [corePackage, "@pplnd/react"] as const;
export type PackageName = (typeof packageNames)[number];

export interface Reference {
	readonly path: string;
	readonly url?: string;
	readonly line?: number;
}

export interface ApiEntry {
	readonly symbol: string;
	readonly importName: string;
	readonly declarations: readonly string[];
	readonly signatures: readonly string[];
	readonly documentation: string;
	readonly documentationSource?: Reference;
	readonly members: readonly string[];
	readonly source: Reference;
}

export interface GuideSection {
	readonly id: string;
	readonly title: string;
	readonly start: number;
	readonly end: number;
}

export interface Guide {
	readonly id: string;
	readonly title: string;
	readonly description: string;
	readonly markdown: string;
	readonly sections: readonly GuideSection[];
	readonly source: Reference;
}

export interface Example {
	readonly id: string;
	readonly title: string;
	readonly description: string;
	readonly code: string;
	readonly symbols: readonly string[];
	readonly guideId: string;
	readonly source: Reference;
}

export interface PackageSnapshot {
	readonly package: PackageName;
	readonly version: string;
	readonly api: readonly ApiEntry[];
	readonly guides: readonly Guide[];
	readonly examples: readonly Example[];
}

export interface Snapshot {
	readonly snapshotBuiltAt?: string;
	readonly packages: readonly PackageSnapshot[];
}

/** Returns the snapshot build time when it is a parseable ISO-8601 timestamp. */
export function readSnapshotBuiltAt(snapshot: Snapshot): string | undefined {
	const value: unknown = snapshot.snapshotBuiltAt;
	if (typeof value !== "string" || Number.isNaN(Date.parse(value))) {
		return undefined;
	}
	return value;
}

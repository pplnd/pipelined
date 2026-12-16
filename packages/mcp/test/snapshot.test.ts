import assert from "node:assert/strict";
import { test } from "vitest";
import { readSnapshotBuiltAt, type Snapshot } from "../src/snapshot.ts";

const snapshot: Snapshot = { packages: [] };

test("snapshot: accepts a parseable build time", () => {
	const builtAt = "2026-01-02T03:04:05.000Z";
	assert.equal(readSnapshotBuiltAt({ ...snapshot, snapshotBuiltAt: builtAt }), builtAt);
});

test("snapshot: omits an absent or unparsable build time", () => {
	assert.equal(readSnapshotBuiltAt(snapshot), undefined);
	assert.equal(readSnapshotBuiltAt({ ...snapshot, snapshotBuiltAt: "not-a-timestamp" }), undefined);
});

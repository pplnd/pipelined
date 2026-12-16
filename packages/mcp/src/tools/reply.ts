import type { createCatalog } from "../catalog.ts";

export const annotations = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };

export type ReplyMetadata = ReturnType<typeof createCatalog>["metadata"] & {
	readonly installedVersion?: string;
	readonly catalogVersion?: string;
	readonly versionMismatch?: boolean;
	readonly snapshotBuiltAt?: string;
};

export function toolReply(metadata: ReplyMetadata, payload: Record<string, unknown>, isError = false) {
	const structuredContent = { ...metadata, ...payload };
	return {
		content: [{ type: "text" as const, text: JSON.stringify(structuredContent) }],
		structuredContent,
		...(isError ? { isError: true } : {}),
	};
}

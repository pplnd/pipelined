// Fixture for docs/src/content/docs/guides/use-load.md.
// Fence-matched and compiled by `scripts/check-doc-fixtures.ts` — keep in sync with the guide.
import { RemoteData, Task } from "@pplnd/core";
import { useLoad } from "@pplnd/react";
import type { ReactNode } from "react";

type GalleryError = { readonly kind: "GalleryError"; readonly message: string; };
declare const GalleryError: new(cause: unknown) => GalleryError;
declare const fetchOriginal: (photoId: string, signal?: AbortSignal) => Promise<Uint8Array>;
declare function Spinner(): ReactNode;
declare function ErrorNotice(props: { readonly error: GalleryError; readonly onRetry: () => void; }): ReactNode;
declare function Photo(props: { readonly bytes: Uint8Array; }): ReactNode;

// --- block: racing photo loads ---
const loadOriginal = (photoId: string) =>
	Task.Result.tryCatch((signal) => fetchOriginal(photoId, signal), { onError: (e) => new GalleryError(e) });

export function OriginalViewer({ photoId }: { photoId: string; }) {
	const { state, reload } = useLoad(loadOriginal(photoId), { deps: [photoId] });

	return RemoteData.matchValue(state, {
		notAsked: () => null,
		loading: () => <Spinner />,
		failure: (error) => <ErrorNotice error={error} onRetry={reload} />,
		success: (original) => <Photo bytes={original} />,
	});
}

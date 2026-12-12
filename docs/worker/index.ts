// Request handler for the docs Worker (pplnd#30, option C). Static assets keep
// their default asset-first behavior for every path not matched by
// `run_worker_first` in wrangler.jsonc; the handler runs only for page routes
// and branches on the Accept header:
//
// - `Accept: text/markdown` -> serve the emitted `<path>.md` asset, forced to
//   `text/markdown; charset=utf-8`.
// - otherwise, or when no markdown counterpart exists -> the HTML page.
//
// Every response carries `Vary: Accept`: the same URL returns different
// representations, and any cache between here and the client must key on the
// header or serve HTML to a markdown agent (and vice versa).

interface AssetsBinding {
	fetch(request: Request): Promise<Response>;
}

interface Env {
	ASSETS: AssetsBinding;
}

const VARY = "Accept";

function prefersMarkdown(request: Request): boolean {
	const accept = request.headers.get("accept") ?? "";
	return accept.split(",").some((part) => (part.trim().split(";")[0] ?? "").toLowerCase() === "text/markdown");
}

// The home page is hand-built HTML with no markdown counterpart; every
// content page maps `/<section>/<page>[/]` to `/<section>/<page>.md`, and
// section roots (`/api/`) map to `/api.md` — matching the emitted assets and
// the `<link rel="alternate">` targets exactly.
function markdownPath(pathname: string): string | null {
	if (pathname === "/") {
		return null;
	}
	const trimmed = pathname.replace(/\/+$/u, "");
	return trimmed === "" ? null : `${trimmed}.md`;
}

function withVary(response: Response): Response {
	const headers = new Headers(response.headers);
	// Append, not set: the asset layer may already vary on something else
	// (e.g. Accept-Encoding) and overwriting would drop that cache directive.
	headers.append("Vary", VARY);
	return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

export default {
	async fetch(request: Request, env: Env): Promise<Response> {
		const url = new URL(request.url);
		if (prefersMarkdown(request)) {
			const mdPath = markdownPath(url.pathname);
			if (mdPath !== null) {
				const markdown = await env.ASSETS.fetch(new Request(new URL(mdPath, url.origin), { headers: request.headers }));
				if (markdown.ok) {
					const headers = new Headers(markdown.headers);
					headers.set("Content-Type", "text/markdown; charset=utf-8");
					headers.append("Vary", VARY);
					return new Response(markdown.body, { status: markdown.status, headers });
				}
			}
		}
		return withVary(await env.ASSETS.fetch(request));
	},
};

// Request handler for the docs Worker (pplnd#30, option C). Static assets keep
// their default asset-first behavior for every path not matched by
// `run_worker_first` in wrangler.jsonc; the handler runs only for page routes
// and branches on the Accept header:
//
// - `Accept` preferring `text/markdown` over `text/html` -> serve the emitted
//   `<path>.md` asset, forced to `text/markdown; charset=utf-8`.
// - otherwise, or when no markdown counterpart exists -> the HTML page.
// - `/api/readme` and `/api/readme/` -> 301 redirect to `/api/`.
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

interface AcceptQuality {
	readonly quality: number;
	readonly specificity: number;
	readonly present: boolean;
}

function acceptQuality(accept: string, exact: string): AcceptQuality {
	let best: AcceptQuality = { quality: 0, specificity: -1, present: false };
	for (const part of accept.split(",")) {
		if (!part.trim()) {
			continue;
		}
		const [rawType, ...rawParams] = part.split(";");
		const mediaType = (rawType ?? "").trim().toLowerCase();
		let specificity: number;
		if (mediaType === exact) {
			specificity = 2;
		} else if (mediaType === "text/*") {
			specificity = 1;
		} else if (mediaType === "*/*") {
			specificity = 0;
		} else {
			continue;
		}
		let quality = 1;
		for (const rawParam of rawParams) {
			const param = rawParam.trim();
			const eqIdx = param.indexOf("=");
			if (eqIdx === -1 || param.slice(0, eqIdx).trim().toLowerCase() !== "q") {
				continue;
			}
			const rawValue = param.slice(eqIdx + 1).trim();
			const parsed = rawValue === "" ? Number.NaN : Number(rawValue);
			quality = Number.isFinite(parsed) ? Math.min(1, Math.max(0, parsed)) : 0;
			break;
		}
		if (specificity > best.specificity || (specificity === best.specificity && quality > best.quality)) {
			best = { quality, specificity, present: true };
		}
	}
	return best;
}

function prefersMarkdown(request: Request): boolean {
	const accept = request.headers.get("accept") ?? "";
	if (!accept.trim()) {
		return false;
	}
	const markdown = acceptQuality(accept, "text/markdown");
	const html = acceptQuality(accept, "text/html");
	// Absent `text/html` means HTML is not explicitly acceptable; a wildcard
	// media range still counts as an HTML match because HTML is the default
	// representation. A wildcard match alone must not select markdown.
	const qHtml = html.present ? html.quality : markdown.present ? 0 : 1;
	if (markdown.quality <= 0 || markdown.quality < qHtml) {
		return false;
	}
	return markdown.specificity === 2 || markdown.quality > qHtml;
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
		if (url.pathname === "/api/readme" || url.pathname === "/api/readme/") {
			return new Response(null, { status: 301, headers: { Location: `/api/${url.search}`, Vary: VARY } });
		}
		if (prefersMarkdown(request)) {
			const mdPath = markdownPath(url.pathname);
			if (mdPath !== null) {
				const markdown = await env.ASSETS.fetch(
					new Request(new URL(mdPath, url.origin), {
						method: request.method,
						headers: request.headers,
						redirect: request.redirect,
					}),
				);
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

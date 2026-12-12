import type { PackageSnapshot } from "./snapshot.ts";

type ReferenceKind = "api" | "guide" | "example";

interface SearchEntry {
	readonly kind: ReferenceKind;
	readonly id: string;
	readonly title: string;
	readonly description: string;
	readonly keywords: string;
}

export interface RankedResult {
	readonly rank: number;
	readonly kind: ReferenceKind;
	readonly id: string;
	readonly title: string;
	readonly description: string;
	readonly package: string;
}

const searchEntry = (
	kind: ReferenceKind,
	id: string,
	title: string,
	description: string,
	body: string,
): SearchEntry => ({
	kind,
	id,
	title,
	description: description.replace(/\s+/gu, " ").slice(0, 240),
	keywords: [id, title, description, body].join(" ").toLowerCase(),
});

function score(words: readonly string[], query: string, entry: SearchEntry): number {
	const name = entry.id.toLowerCase();
	const title = entry.title.toLowerCase();
	if (name === query || title === query) {
		return 3;
	}
	if (words.every((word) => name.includes(word) || title.includes(word))) {
		return 2;
	}
	return words.every((word) => entry.keywords.includes(word)) ? 1 : 0;
}

export function createCatalog(snapshot: PackageSnapshot) {
	const metadata = { package: snapshot.package, version: snapshot.version };
	const api = new Map(snapshot.api.map((entry) => [entry.symbol, entry]));
	const guides = new Map(snapshot.guides.map((entry) => [entry.id, entry]));
	const examples = new Map(snapshot.examples.map((entry) => [entry.id, entry]));
	const entries = [
		...snapshot.api.map((entry) => searchEntry("api", entry.symbol, entry.symbol, entry.documentation, "")),
		...snapshot.guides.map((entry) => searchEntry("guide", entry.id, entry.title, entry.description, entry.markdown)),
		...snapshot.examples.map((entry) =>
			searchEntry("example", entry.id, entry.title, entry.description, entry.symbols.join(" "))
		),
	];

	return {
		metadata,
		/** All matches ranked best first. Callers merge catalogs and slice to the requested limit. */
		search(query: string): readonly RankedResult[] {
			const normalized = query.toLowerCase();
			const words = normalized.split(/\s+/u);
			return entries.map((entry) => ({ entry, rank: score(words, normalized, entry) })).filter(({ rank }) => rank > 0)
				.sort((left, right) => right.rank - left.rank || left.entry.id.localeCompare(right.entry.id, "en")).map((
					{ entry, rank },
				) => ({
					rank,
					kind: entry.kind,
					id: entry.id,
					title: entry.title,
					description: entry.description,
					package: snapshot.package,
				}));
		},
		getApi(symbol: string) {
			const entry = api.get(symbol);
			if (!entry) {
				return undefined;
			}
			return {
				...entry,
				importSpecifier: snapshot.package,
				exampleIds: snapshot.examples.filter((example) => example.symbols.includes(symbol)).map((example) => example.id),
			};
		},
		getGuide(id: string, sectionId?: string) {
			const guide = guides.get(id);
			if (!guide) {
				return undefined;
			}
			const { markdown, sections, ...details } = guide;
			const section = sections.find((entry) => entry.id === sectionId);
			return {
				...details,
				sections: sections.map(({ id: sectionKey, title }) => ({ id: sectionKey, title })),
				markdown: sectionId === undefined ? markdown : section && markdown.slice(section.start, section.end).trim(),
			};
		},
		getExample(id: string) {
			return examples.get(id);
		},
	};
}

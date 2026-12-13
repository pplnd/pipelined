import { getCollection } from "astro:content";

const base = "https://pplnd.dev";
const groups = [
	{ prefix: "basics/", title: "Start here" },
	{ prefix: "guides/", title: "Module guides" },
	{ prefix: "recipes/", title: "Checked recipes" },
	{ prefix: "api/", title: "API reference" },
];

export async function llmsText(full: boolean): Promise<Response> {
	const entries = (await getCollection("docs")).filter((entry) =>
		groups.some(({ prefix }) => entry.id.startsWith(prefix))
	).sort((left, right) => left.id.localeCompare(right.id, "en"));
	const lines = [
		"# pipelined",
		"",
		"> Typed errors, explicit optional values, and composable pipelines for TypeScript.",
		"",
		full
			? "Browse the [document index](https://pplnd.dev/llms.txt)."
			: "Read the [complete text](https://pplnd.dev/llms-full.txt).",
		"",
	];
	for (const group of groups) {
		const selected = entries.filter(({ id }) => id.startsWith(group.prefix));
		lines.push(`## ${group.title}`, "");
		for (const entry of selected) {
			const title = entry.data.title ?? entry.id;
			const url = `${base}/${entry.id}/`;
			if (full) {
				lines.push(`### ${title}`, "", url, "", entry.body ?? "", "");
			} else {
				const { description } = entry.data;
				lines.push(`- [${title}](${url})${description ? `: ${description}` : ""}`);
			}
		}
		lines.push("");
	}
	return new Response(lines.join("\n"), { headers: { "Content-Type": "text/plain; charset=utf-8" } });
}

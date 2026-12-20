// @ts-check
import mdx from "@astrojs/mdx";
import { defineConfig } from "astro/config";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { pplndCodeTheme } from "./src/codeTheme.ts";

export default defineConfig({
	site: "https://pplnd.dev",
	integrations: [
		mdx(),
		{
			name: "css-module-class-names",
			hooks: {
				"astro:config:setup": ({ command, updateConfig }) => {
					const generateScopedName = command === "build" ? "_[hash:base64:4]" : "[name]__[local]";
					updateConfig({ vite: { css: { modules: { generateScopedName } } } });
				},
			},
		},
		{
			name: "strip-build-junk",
			hooks: {
				"astro:build:done": ({ dir }) => {
					const outDir = fileURLToPath(dir);
					for (const file of fs.globSync("**/.DS_Store", { cwd: outDir })) {
						fs.rmSync(path.join(outDir, file), { force: true });
					}
				},
			},
		},
	],
	markdown: { shikiConfig: { theme: pplndCodeTheme } },
});

import { readFileSync } from "node:fs";
import { defineConfig } from "tsdown";

const { version } = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8")) as {
	readonly version: string;
};

// The CLI ships as one self-contained file: runtime dependencies and the HTTP transport
// are inlined statically, and the server version is injected, so dist/ runs without
// node_modules or the package manifest.
export default defineConfig({
	entry: { cli: "src/cli.ts" },
	format: "esm",
	outExtensions() {
		return { js: ".js" };
	},
	outDir: "dist",
	clean: true,
	target: "es2022",
	publint: true,
	noExternal: [/^@modelcontextprotocol\//u, /^zod/u, /^@babel\/parser/u],
	define: { PPLND_MCP_VERSION: JSON.stringify(version) },
});

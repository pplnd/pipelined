import { readFileSync } from "node:fs";
import { checkSnippet } from "../src/compiler.ts";
import { resolveWorkspace } from "../src/workspace.ts";
import { cases, configurations } from "./cases.ts";
import { report } from "./report.ts";

const [command = "plan", input, workspace] = process.argv.slice(2);

switch (command) {
	case "plan":
		console.log(JSON.stringify({ configurations, cases }, null, 2));
		break;
	case "report":
		if (!input) {
			throw new Error("Usage: pnpm bench report <results.json>");
		}
		console.log(JSON.stringify(report(JSON.parse(readFileSync(input, "utf8"))), null, 2));
		break;
	case "check":
		if (!input || !workspace) {
			throw new Error("Usage: pnpm bench check <answer.ts> <workspace>");
		}
		console.log(
			JSON.stringify(
				await checkSnippet(
					resolveWorkspace(workspace),
					readFileSync(input, "utf8"),
					input.endsWith(".tsx") ? "tsx" : "ts",
					false,
				),
				null,
				2,
			),
		);
		break;
	default:
		throw new Error("Expected one of plan, report, or check.");
}

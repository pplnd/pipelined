import path from "node:path";
import { expect, test } from "vitest";
import { compileDocExamples, runTsc } from "../../../../scripts/check-doc-examples.ts";

const projectRoot = path.resolve(__dirname, "../../../..");

test("DocExamples: accepts a valid self-contained example", () => {
	const diagnostics = compileDocExamples(projectRoot, [{
		source: "valid.ts",
		extension: "ts",
		code:
			'import { Result, Task } from "@pplnd/core";\nexport const value = Task.Result.make.ok(1);\nexport const result: Result<string, number> = Result.make.ok(2);\n',
	}]);

	expect(diagnostics).toStrictEqual([]);
});

test("DocExamples: reports genuine type errors in a self-contained example", () => {
	const diagnostics = compileDocExamples(projectRoot, [{
		source: "invalid.ts",
		extension: "ts",
		code:
			'import { Task } from "@pplnd/core";\nconst doubled = (value) => value * 2;\nconst text: string = (null as unknown);\nexport { doubled, Task };\n',
	}]);

	expect(diagnostics.map((diagnostic) => diagnostic.code)).toContain("TS7006");
	expect(diagnostics.map((diagnostic) => diagnostic.code)).toContain("TS2322");
});

test("DocExamples: reports a compiler failure that has no positioned diagnostic", () => {
	const { diagnostics } = runTsc(path.join(projectRoot, "missing-doc-examples-tsconfig.json"), projectRoot);

	expect(diagnostics.length).toBeGreaterThan(0);
	expect(diagnostics.some((diagnostic) => diagnostic.code.startsWith("TS"))).toBe(true);
});

test("DocExamples: an unrelated domain call does not suppress genuine errors", () => {
	const diagnostics = compileDocExamples(projectRoot, [{
		source: "invalid-with-domain-call.ts",
		extension: "ts",
		code:
			'import { Task } from "@pplnd/core";\nconst doubled = (value) => value * 2;\nconst text: string = (null as unknown);\nsendAnalytics("ok");\nexport { doubled, Task };\n',
	}]);

	expect(diagnostics.map((diagnostic) => diagnostic.code)).toContain("TS7006");
	expect(diagnostics.map((diagnostic) => diagnostic.code)).toContain("TS2322");
});

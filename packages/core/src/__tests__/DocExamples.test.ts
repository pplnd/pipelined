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

test("DocExamples: a domain call inside a nested function does not suppress sibling errors", () => {
	const diagnostics = compileDocExamples(projectRoot, [{
		source: "nested-function-domain-call.ts",
		extension: "ts",
		code:
			'import { Task } from "@pplnd/core";\nfunction run() {\n  const doubled = (value) => value * 2;\n  const text: string = (null as unknown);\n  sendAnalytics("ok");\n}\nexport { run, Task };\n',
	}]);

	expect(diagnostics.map((diagnostic) => diagnostic.code)).toContain("TS7006");
	expect(diagnostics.map((diagnostic) => diagnostic.code)).toContain("TS2322");
});

test("DocExamples: an arrow body domain call does not suppress sibling errors", () => {
	const diagnostics = compileDocExamples(projectRoot, [{
		source: "arrow-body-domain-call.ts",
		extension: "ts",
		code:
			'import { Task } from "@pplnd/core";\nconst run = () => {\n  const doubled = (value) => value * 2;\n  const text: string = (null as unknown);\n  sendAnalytics("ok");\n};\nexport { run, Task };\n',
	}]);

	expect(diagnostics.map((diagnostic) => diagnostic.code)).toContain("TS7006");
	expect(diagnostics.map((diagnostic) => diagnostic.code)).toContain("TS2322");
});

test("DocExamples: a comment mentioning a stub does not suppress a genuine error", () => {
	const diagnostics = compileDocExamples(projectRoot, [{
		source: "comment-mentions-stub.ts",
		extension: "ts",
		code:
			'import { Task } from "@pplnd/core";\n// sendAnalytics is mentioned here\nconst text: string = (null as unknown);\nsendAnalytics("ok");\nexport { Task };\n',
	}]);

	expect(diagnostics.map((diagnostic) => diagnostic.code)).toContain("TS2322");
});

test("DocExamples: a domain helper cannot hide a misspelled root or a bad member in its argument", () => {
	const diagnostics = compileDocExamples(
		projectRoot,
		["Reslut.make.ok(1)", "loadUser(((): Result<never, string> => Result.make.ok('x'))().missing)", "loadUser('valid')"]
			.map((expression) => ({
				source: "Deferred.ts",
				extension: "ts",
				code: `import { Result } from "@pplnd/core";\n${expression};`,
			})),
	);

	expect(diagnostics).toHaveLength(2);
	expect(diagnostics.some((item) => item.message.includes("Reslut"))).toBe(true);
	expect(diagnostics.some((item) => item.code === "TS2339" && item.message.includes("missing"))).toBe(true);
});

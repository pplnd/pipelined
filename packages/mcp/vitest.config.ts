import { defineConfig } from "vitest/config";

export default defineConfig({
	test: {
		include: ["test/**/*.test.ts"],
		coverage: {
			provider: "v8",
			reporter: ["lcov", "text", "html"],
			// src/cli.ts and benchmark/run.ts are the entry glue (parse argv, dispatch, print): the
			// executable counterparts of the barrel files core excludes, exercised end to end by
			// the CLI tests and the bench harness.
			exclude: ["src/cli.ts", "benchmark/run.ts"],
			include: ["src/**/*.ts", "benchmark/**/*.ts"],
			thresholds: { statements: 100, branches: 100, functions: 100, lines: 100, perFile: true },
		},
	},
});

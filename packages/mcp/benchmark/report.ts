import * as z from "zod/v4";
import { type BenchmarkCase, cases, configurations } from "./cases.ts";

const caseNames = Object.keys(cases) as BenchmarkCase[];
const runSchema = z.strictObject({
	case: z.enum(caseNames),
	configuration: z.enum(configurations),
	trial: z.number().int().positive(),
	compiled: z.boolean(),
	checks: z.record(z.string(), z.boolean()),
	inventedApis: z.array(z.string()),
	libraryMisuses: z.array(z.string()),
	tokens: z.number().int().nonnegative().optional(),
	elapsedMs: z.number().nonnegative().optional(),
});

function mean(values: readonly (number | undefined)[]): number | undefined {
	const measured = values.filter((value) => value !== undefined);
	return measured.length === 0 ? undefined : measured.reduce((total, value) => total + value, 0) / measured.length;
}

export function report(input: unknown) {
	const { model, runs } = z.strictObject({ model: z.string().trim().min(1), runs: z.array(runSchema).nonempty() }).parse(
		input,
	);
	const seen = new Set<string>();
	for (const run of runs) {
		const key = `${run.case}/${run.trial}/${run.configuration}`;
		if (seen.has(key)) {
			throw new Error(`Duplicate benchmark run: ${key}`);
		}
		seen.add(key);
		const expected = cases[run.case].checks;
		if (
			Object.keys(run.checks).length !== expected.length || !expected.every((check) => Object.hasOwn(run.checks, check))
		) {
			throw new Error(`Behavior checks do not match the benchmark case: ${key}`);
		}
	}
	const groups = new Map<string, Set<string>>();
	for (const run of runs) {
		const key = `${run.case}/${run.trial}`;
		const group = groups.get(key) ?? new Set<string>();
		group.add(run.configuration);
		groups.set(key, group);
	}
	const coverage = [...groups].every(([, group]) => group.size === configurations.length)
		&& caseNames.every((name) => runs.some((run) => run.case === name));
	return {
		model,
		completeMatrix: coverage,
		results: configurations.map((configuration) => {
			const selected = runs.filter((run) => run.configuration === configuration);
			return {
				configuration,
				runs: selected.length,
				compilePasses: selected.filter((run) => run.compiled).length,
				behaviorPasses: selected.filter((run) => run.compiled && Object.values(run.checks).every(Boolean)).length,
				inventedApis: selected.reduce((count, run) => count + run.inventedApis.length, 0),
				libraryMisuses: selected.reduce((count, run) => count + run.libraryMisuses.length, 0),
				meanTokens: mean(selected.map((run) => run.tokens)),
				meanElapsedMs: mean(selected.map((run) => run.elapsedMs)),
			};
		}),
	};
}

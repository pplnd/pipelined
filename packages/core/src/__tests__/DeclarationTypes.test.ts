import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { expect, test } from "vitest";

const coreRoot = path.resolve(__dirname, "../..");
const distEntry = path.join(coreRoot, "dist/index.d.ts");

const consumerSource = `
import { Aborted, Maybe, Rec, RemoteData, Result, Task, Validation } from "@pplnd/core";

interface RF { readonly a: Result<string, number>; readonly b?: Result<string, number>; }
interface MF { readonly a: Maybe<number>; readonly b?: Maybe<number>; }
interface VF { readonly a: Validation<string, number>; readonly b?: Validation<string, number>; }
interface DF { readonly a: RemoteData<string, number>; readonly b?: RemoteData<string, number>; }
interface TRF { readonly a: Task.Result<string, number>; readonly b?: Task.Result<string, number>; }
interface TMF { readonly a: Task.Maybe<number>; readonly b?: Task.Maybe<number>; }
interface TVF { readonly a: Task.Validation<string, number>; readonly b?: Task.Validation<string, number>; }

declare const rf: RF;
declare const mf: MF;
declare const vf: VF;
declare const df: DF;
declare const trf: TRF;
declare const tmf: TMF;
declare const tvf: TVF;

const r: Result<string, { readonly a: number; readonly b?: number }> = Result.struct(rf);
const m: Maybe<{ readonly a: number; readonly b?: number }> = Maybe.struct(mf);
const v: Validation<string, { readonly a: number; readonly b?: number }> = Validation.struct(vf);
const d: RemoteData<string, { readonly a: number; readonly b?: number }> = RemoteData.struct(df);
const tr: Task.Result<string | Aborted, { readonly a: number; readonly b?: number }> = Task.Result.struct(trf);
const tm: Task.Maybe<{ readonly a: number; readonly b?: number }> = Task.Maybe.struct(tmf);
const tv: Task.Validation<string, { readonly a: number; readonly b?: number }> = Task.Validation.struct(tvf);
const rec: Result<never, { readonly a: number; readonly b?: number }> = Rec.sequence.Result({
	a: Result.make.ok(1),
	b: undefined,
});

void r; void m; void v; void d; void tr; void tm; void tv; void rec;
`;

test("DeclarationTypes: optional struct results assign under exactOptionalPropertyTypes on TS 7 and TS 6", () => {
	if (!fs.existsSync(distEntry)) {
		execFileSync("pnpm", ["build"], { cwd: coreRoot, stdio: "pipe" });
	}
	const tempDirectory = fs.mkdtempSync(path.join(os.tmpdir(), "pipelined-declaration-types-"));
	try {
		const consumerPath = path.join(tempDirectory, "consumer.ts");
		const configPath = path.join(tempDirectory, "tsconfig.json");
		fs.writeFileSync(consumerPath, consumerSource, "utf8");
		fs.writeFileSync(
			configPath,
			JSON.stringify({
				compilerOptions: {
					exactOptionalPropertyTypes: true,
					lib: ["ESNext", "DOM"],
					module: "ESNext",
					moduleResolution: "bundler",
					noEmit: true,
					paths: { "@pplnd/core": [distEntry] },
					strict: true,
					skipLibCheck: true,
					target: "ES2022",
					types: [],
				},
				include: ["consumer.ts"],
			}),
			"utf8",
		);
		const runTsc = (compiler: string): string => {
			try {
				execFileSync(process.execPath, [compiler, "-p", configPath, "--pretty", "false"], {
					cwd: tempDirectory,
					encoding: "utf8",
					stdio: "pipe",
				});
				return "";
			} catch (error) {
				const failure = error as { readonly stdout?: string; readonly stderr?: string; readonly message?: string; };
				return `${failure.stdout ?? ""}${failure.stderr ?? ""}` || failure.message || "tsc failed";
			}
		};
		const ts7 = runTsc(path.join(coreRoot, "node_modules/typescript/bin/tsc"));
		const ts6 = runTsc(path.join(coreRoot, "node_modules/typescript-6/bin/tsc"));

		expect({ ts7, ts6 }).toStrictEqual({ ts7: "", ts6: "" });
	} finally {
		fs.rmSync(tempDirectory, { recursive: true, force: true });
	}
});

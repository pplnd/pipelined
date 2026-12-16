import assert from "node:assert/strict";
import { test } from "vitest";
import { analyzeUsage, migrate } from "../src/analysis.ts";

function findingsOf(result: ReturnType<typeof analyzeUsage>) {
	if ("error" in result) {
		assert.fail(JSON.stringify(result.error));
	}
	return result.findings;
}

function migrationsOf(result: ReturnType<typeof migrate>) {
	if ("error" in result) {
		assert.fail(JSON.stringify(result.error));
	}
	return result.migrations;
}

test("analyze_usage: names eager work, omitted signals and nested containers", () => {
	const code =
		`import { Task as Async, Result } from "@pplnd/core"; Async.Result.tryCatch(fetch("/"), { onError: String }); Async.Result.tryCatch((signal) => fetch("/"), { onError: String }); Result.map((value: number) => Result.make.ok(value));`;
	const findings = findingsOf(analyzeUsage(code, "ts"));
	assert.deepEqual(findings.map(({ code: finding }) => finding), ["PPLND001", "PPLND003", "PPLND005"]);
});

test("analyze_usage: distinguishes quota placement, JSON trust and loss of a Both value", () => {
	const code = `import { Json as Wire, RateLimiter, Task, These, pipe } from "@pplnd/core";
Wire.parse<Device>(payload);
Wire.parse(payload);
Wire.parse<unknown>(payload);
const limiter = RateLimiter.make(config);
limiter.run(pipe(request, Task.Result.retry(policy)));
pipe(() => limiter.run(request), Task.Result.retry(policy));
other.run(pipe(request, Task.Result.retry(policy)));
const reading = These.make.both(42, "warm");
pipe(reading, These.chainSecond(update));
pipe(reading, These.mapSecond(format));
pipe(These.make.second("warm"), These.chainSecond(update));
function inspect(reading: Reading) { return pipe(reading, These.chainSecond(update)); }`;
	const findings = findingsOf(analyzeUsage(code, "ts"));
	assert.deepEqual(findings.map(({ code: finding, location }) => [finding, location?.line]), [
		["PPLND006", 2],
		["PPLND007", 6],
		["PPLND008", 10],
	]);
});

test("analyze_usage: distinguishes awaited delivery, graph execution and effect ownership", () => {
	const code = `import { EventBus as Bus, Graph, Machine } from "@pplnd/core";
await Bus.emit(bus, event);
Bus.emit(bus, event);
await Graph.run(input);
await Graph.run(input)(graph);
const runForInput = Graph.run(input);
const table = { idle: { entry() {} } };
const machine = Machine.make(table);
Machine.to.reducer(machine);
Machine.interpret(machine, options);
Machine.to.reducer(Machine.make({ idle: { on: { entry: handler } } }));
Machine.to.reducer(Machine.make({ idle: { exit: cleanup } }));
await unrelated.emit(event);`;
	const findings = findingsOf(analyzeUsage(code, "ts"));
	assert.deepEqual(findings.map(({ code: finding, location }) => [finding, location?.line]), [
		["PPLND009", 2],
		["PPLND010", 4],
		["PPLND011", 9],
		["PPLND011", 12],
	]);
});

test("analyze_usage: distinguishes unsettled deferred, truthy text and lossy integer conversion", () => {
	const code = `import { BigNum, Bool, Deferred } from "@pplnd/core";
Deferred.from.Promise(fetch("/api/orders"));
Deferred.from.Promise(Promise.reject(new Error("unavailable")));
Deferred.from.Promise(loadOrder().then((response) => response.json()));
Deferred.from.Promise(loadOrder().then((response) => response.json(), (error) => report(error)));
Deferred.from.Promise(Promise.resolve(order));
Deferred.race([]);
Deferred.race([first, second]);
Bool.from.truthy("false");
Bool.from.truthy("no");
Bool.from.truthy(flag);
Bool.from.truthy("maybe");
BigNum.from.number(Number(rawText));
BigNum.from.number(42);`;
	const findings = findingsOf(analyzeUsage(code, "ts"));
	assert.deepEqual(findings.map(({ code: finding, location }) => [finding, location?.line]), [
		["PPLND012", 2],
		["PPLND012", 3],
		["PPLND013", 7],
		["PPLND014", 9],
		["PPLND014", 10],
		["PPLND015", 13],
	]);
});

test("analyze_usage: reports repeated State runs and a discarded effect subscription", () => {
	const code = `import { EventBus, State } from "@pplnd/core";
import { useEffect } from "react";
State.evaluate(0)(program);
State.execute(0)(program);
State.evaluate(0)(program);
State.evaluate(1)(program);
State.evaluate(0)(otherProgram);
const [value, finalState] = State.run(0)(program);
useEffect(() => {
	EventBus.subscribe(bus, "tick").tap(refresh);
}, [bus]);
useEffect(() => {
	return EventBus.subscribe(bus, "tick").tap(refresh);
}, [bus]);
useEffect(() => {
	const stop = EventBus.subscribe(bus, "tick").tap(refresh);
	return stop;
}, [bus]);
useEffect(() => {
	EventBus.subscribe(bus, ["tick", "tock"]).tap(refresh);
}, [bus]);
const stop = EventBus.subscribe(bus, "tick").tap(refresh);`;
	const findings = findingsOf(analyzeUsage(code, "ts"));
	assert.deepEqual(findings.map(({ code: finding, location }) => [finding, location?.line]), [
		["PPLND016", 4],
		["PPLND016", 5],
		["PPLND017", 10],
	]);
});

test("analyze_usage: recovers from semantic errors and reports structural damage with a position", () => {
	const code = `import { Deferred } from "@pplnd/core";
let attempt = 1;
let attempt = 2;
Deferred.from.Promise(fetch("/api/orders"));`;
	const findings = findingsOf(analyzeUsage(code, "ts"));
	assert.deepEqual(findings.map(({ code: finding }) => finding), ["PPLND012"]);

	const broken = analyzeUsage("const total = ;", "ts");
	assert.equal(broken.error?.code, "syntax_error");
	assert.ok(broken.error && "line" in broken.error && typeof broken.error.line === "number");
});

test("analyze_usage: shadows only bind in their own scope, not the whole file", () => {
	// An unrelated binding inside another function no longer disables the rule.
	const shadowed = `import { Result } from "@pplnd/core";
export const bad = Result.map((v: number) => Result.make.ok(v));
function helper() { const Result = 2; return Result; }`;
	assert.deepEqual(findingsOf(analyzeUsage(shadowed, "ts")).map(({ code }) => code), ["PPLND005"]);
	// A binding inside the reference's own scope still suppresses it.
	const local = `import { Result } from "@pplnd/core";
function helper() {
	const Result = 2;
	return Result.make.ok(Result.make.err(1));
}`;
	assert.deepEqual(findingsOf(analyzeUsage(local, "ts")), []);
	// A same-scope redeclaration of an imported name suppresses the rule too.
	const top = `import { Result } from "@pplnd/core";
const Result = 2;
export const bad = Result.map((v: number) => Result.make.ok(v));`;
	assert.deepEqual(findingsOf(analyzeUsage(top, "ts")), []);
});

test("migrate: rewrites a nullish fallback and skips suspended right-hand sides", () => {
	const plain = migrationsOf(migrate('input ?? "default"', "ts"));
	const [rewrite] = plain;
	assert.ok(rewrite);
	assert.deepEqual(
		{
			pattern: rewrite.pattern,
			imports: rewrite.imports,
			replacement: rewrite.replacement,
			guide: rewrite.guide,
			location: rewrite.location,
		},
		{
			pattern: "nullish-fallback",
			imports: ["Maybe", "pipe"],
			replacement: 'pipe(Maybe.from.nullable((input)), Maybe.getOrElse(() => ("default")))',
			guide: "guides/maybe",
			location: { line: 1, column: 1 },
		},
	);
	assert.deepEqual(migrationsOf(migrate("value ?? await load()", "ts")), []);
});

test("migrate: rewrites a value-returning try statement whose branches return different types", () => {
	const source = `function summarise(raw: string) {
	try { return { ok: true, value: JSON.parse(raw) }; }
	catch (error) { return { ok: false, reason: String(error) }; }
}`;
	const migrations = migrationsOf(migrate(source, "ts"));
	const [migration] = migrations;
	assert.ok(migration);
	assert.equal(migration.pattern, "returning-try-catch");
	assert.deepEqual(migration.imports, ["Result"]);
	assert.match(migration.replacement ?? "", /^return Result\.matchValue\(Result\.tryCatch/u);
	assert.match(migration.replacement ?? "", /err: \(error\) => \(\{ ok: false, reason: String\(error\) \}\)/u);
});

test("migrate: preserves contextual return types by offering guidance instead of a rewrite", () => {
	const branches = 'try { return { kind: "ready", value: read() }; } catch { return { kind: "failed" }; }';
	for (
		const declaration of [`function load(): Load { ${branches} }`, `const load: () => Load = () => { ${branches} };`]
	) {
		const code = `type Load = { kind: "ready"; value: number } | { kind: "failed" };
declare function read(): number;
${declaration}`;
		const migrations = migrationsOf(migrate(code, "ts"));
		const [advisory] = migrations;
		assert.ok(advisory);
		assert.equal(migrations.length, 1);
		assert.equal(advisory.pattern, "try-catch");
		assert.equal(advisory.replacement, undefined);
	}
});

test("migrate: rewrites an inferred function return with surrounding statements and a bare catch", () => {
	const source = `function load(raw: string) {
	const attempt = read(raw);
	try { return Number(attempt); }
	catch { return null; }
}`;
	const migrations = migrationsOf(migrate(source, "ts"));
	const [migration] = migrations;
	assert.ok(migration);
	assert.equal(migration.pattern, "returning-try-catch");
	assert.match(migration.replacement ?? "", /err: \(\) => \(null\)/u);
});

test("migrate: rewrites an inferred function return and a caught parameter fallback", () => {
	const source = `function load(raw: string) {
	try { return Number(raw); }
	catch (error) { return error.message; }
}`;
	const migrations = migrationsOf(migrate(source, "ts"));
	const [migration] = migrations;
	assert.ok(migration);
	assert.equal(migration.pattern, "returning-try-catch");
	assert.match(migration.replacement ?? "", /err: \(error\) => \(error\.message\)/u);
});

test("migrate: offers the try-catch mapping for a finally cleanup and refuses recovered code", () => {
	const cleanup = `function attempt() {
	try { return start(); } catch { return null; } finally { close(); }
}`;
	assert.equal(migrationsOf(migrate(cleanup, "ts")).length, 0);
	const recovered = `import { Deferred } from "@pplnd/core";
let attempt = 1;
let attempt = 2;
Deferred.from.Promise(fetch("/api/orders"));`;
	const refusal = migrate(recovered, "ts");
	assert.equal(refusal.error?.code, "syntax_error");
	assert.match(refusal.error?.message ?? "", /already been declared/u);
});

test("migrate: reports the position of structural damage", () => {
	const { error } = migrate("const total = ;", "ts");
	assert.equal(error?.code, "syntax_error");
	assert.ok(error && typeof error.line === "number" && typeof error.column === "number");
});

test("analyze_usage: names a Task.make fetch and double-wrapped recovery", () => {
	const code = `import { Result, Task } from "@pplnd/core";
Task.make(fetch("/api/orders"));
export const label = Result.make.ok(Result.getOrElse(() => "fallback")(reading));`;
	const findings = findingsOf(analyzeUsage(code, "ts"));
	assert.deepEqual(findings.map(({ code: finding }) => finding), ["PPLND002", "PPLND004"]);
});

test("analyze_usage: keeps reducer dispatch advice for tables with non-object states", () => {
	const code = `import { Machine } from "@pplnd/core";
Machine.to.reducer(Machine.make({ idle: "literal", ready: { entry() {} } }));`;
	const findings = findingsOf(analyzeUsage(code, "ts"));
	assert.deepEqual(findings.map(({ code: finding }) => finding), ["PPLND011"]);
});

test("migrate: keeps the mapping advisory when the branches suspend", () => {
	const source = `async function load() {
	try { return await read(); }
	catch (error) { return error.message; }
}`;
	const migrations = migrationsOf(migrate(source, "ts"));
	const [advisory] = migrations;
	assert.ok(advisory);
	assert.equal(advisory.pattern, "try-catch");
	assert.equal(advisory.replacement, undefined);
});

test("analyze_usage: reads namespace imports, skips type specifiers, and ignores plain effect calls", () => {
	const code = `import * as Pipelined from "@pplnd/core";
import { type Result, Deferred } from "@pplnd/core";
import { useEffect } from "react";
Pipelined.EventBus.emit(bus, event);
useEffect(() => {
	Deferred.from.Promise(fetch("/api/orders"));
}, []);`;
	const findings = findingsOf(analyzeUsage(code, "ts"));
	assert.deepEqual(findings.map(({ code: finding }) => finding), ["PPLND012"]);
});

test("analyze_usage: ignores imports that are neither bundled package", () => {
	const code = `import { helper } from "./local";
import { Deferred } from "@pplnd/core";
helper.bus = Deferred.from.Promise(fetch("/api/orders"));`;
	const findings = findingsOf(analyzeUsage(code, "ts"));
	assert.deepEqual(findings.map(({ code: finding }) => finding), ["PPLND012"]);
});

test("analyze_usage: keeps unsupported shapes silent", () => {
	const code = `import { Machine, Result, State, Task } from "@pplnd/core";
import { useEffect } from "react";
import { helper } from "./local";
import { "data" as dataAlias } from "@pplnd/core";
Task.make();
const machine = Machine.make(config);
let unwired;
export { exported } from "./elsewhere";
Machine.to.reducer(machine);
Machine.to.reducer(externalMachine);
Machine.to.reducer(Machine.make({ idle: { [event]: handler } }));
Machine.to.reducer(Machine.make({ idle: { entry: undefined } }));
Machine.to.reducer(Machine.make({ ready: { "on": cleanup } }));
State.evaluate(0)();
for (const item of items) { total += item; }
for (const key in table) { total += key.length; }
for (let index = 0; index < items.length; index += 1) { total += index; }
try { total += read(); } catch (error) { total += Number(error.message); }
class Gate { static { Gate.open = true; } }
const program = build();
State.evaluate(0)(program);
State.execute(0)(program);
Result.map((value: number) => { const doubled = value * 2; return Result.make.ok(doubled); });
Result.map((value: number) => wrapped(value));
Result.map(function mapper(value: number) { return Result.make.ok(value); });
Result.map((value: number) => Result.make.err(fail(value)));
Task.Result.map((value: number) => Task.Result.make.ok(value));
Task.Result.map((value: number) => Task.Result.make.err(fail(value)));
useEffect(() => {
	busy = true;
	bus.tap(refresh);
	other.subscribe(topic).tap(refresh);
}, [bus]);
export * from "./other";
let unwired;
Deferred.from.Promise();
Deferred.from.Promise(order);
dataAlias.Deferred.from.Promise(fetch("/api/orders"));`;
	const findings = findingsOf(analyzeUsage(code, "tsx"));
	assert.deepEqual(findings.map(({ code: finding }) => finding), [
		"PPLND016",
		"PPLND005",
		"PPLND005",
		"PPLND005",
		"PPLND005",
	]);
});

test("analyze_usage: shadowed globals, foreign machines and shadowed imports stay silent", () => {
	const code = `import { Deferred, Machine, RateLimiter, Result, Task } from "@pplnd/core";
const fetch = shadowedFetch;
const Promise = shadowedPromise;
Deferred.from.Promise(fetch("/api/orders"));
Task.Result.tryCatch(new Promise((resolve) => resolve(order)), { onError: String });
RateLimiter.make(config).run(request);
Deferred.race(candidates);
Task.Result.map((value: number) => Result.make.ok(value));
Result.map((value: number) => { sideEffect(); });
declare function remote(): void;
export { helper } from "./local";
const machine = Machine.make({ ready: { "on": cleanup } });
Machine.to.reducer(machine);`;
	const findings = findingsOf(analyzeUsage(code, "ts"));
	assert.deepEqual(findings.map(({ code: finding }) => finding), []);
});

test("analyze_usage: a non-call then receiver does not crash the analyzer", () => {
	const code = `import { Deferred } from "@pplnd/core";
const p = Promise.resolve(1);
Deferred.from.Promise(p.then((x) => x));`;
	const findings = findingsOf(analyzeUsage(code, "ts"));
	assert.deepEqual(findings, []);
});

test("analyze_usage: a shadowing function parameter suppresses the fetch finding", () => {
	const code = `import { Deferred } from "@pplnd/core";
const load = (fetch: (u: string) => Promise<Response>) => Deferred.from.Promise(fetch("/"));`;
	const findings = findingsOf(analyzeUsage(code, "ts"));
	assert.deepEqual(findings, []);
});

test("analyze_usage: a method named fetch does not shadow the global fetch inside its body", () => {
	const methodCode = `import { Deferred } from "@pplnd/core";
class Loader {
	fetch() { return Deferred.from.Promise(fetch("/")); }
}`;
	assert.deepEqual(findingsOf(analyzeUsage(methodCode, "ts")).map(({ code }) => code), ["PPLND012"]);

	const objectCode = `import { Deferred } from "@pplnd/core";
const loader = { fetch() { return Deferred.from.Promise(fetch("/")); } };`;
	assert.deepEqual(findingsOf(analyzeUsage(objectCode, "ts")).map(({ code }) => code), ["PPLND012"]);
});

test("analyze_usage: an object method or catch binding does not leak to the enclosing block", () => {
	const objectMethod = `import { Result } from "@pplnd/core";
const h = { m() { const Result = 1; return Result; } };
Result.map((value: number) => Result.make.ok(value));`;
	const methodFindings = findingsOf(analyzeUsage(objectMethod, "ts"));
	assert.deepEqual(methodFindings.map(({ code }) => code), ["PPLND005"]);

	const catchBinding = `import { Result } from "@pplnd/core";
try { work(); } catch (Result) { report(Result); }
Result.map((value: number) => Result.make.ok(value));`;
	const catchFindings = findingsOf(analyzeUsage(catchBinding, "ts"));
	assert.deepEqual(catchFindings.map(({ code }) => code), ["PPLND005"]);
});

test("analyze_usage: a reassigned identifier is not treated as the same State input", () => {
	const code = `import { State } from "@pplnd/core";
let n = 0;
State.evaluate(n)(program);
n += 1;
State.evaluate(n)(program);`;
	const findings = findingsOf(analyzeUsage(code, "ts"));
	assert.deepEqual(findings, []);
});

test("analyze_usage: an updated counter is not treated as the same State input", () => {
	const code = `import { State } from "@pplnd/core";
let n = 0;
State.evaluate(n)(program);
n++;
const holder = { count: 0 };
holder.count++;
State.evaluate(n)(program);`;
	const findings = findingsOf(analyzeUsage(code, "ts"));
	assert.deepEqual(findings, []);
});

test("migration: returning-try-catch preserves an explicit catch annotation", () => {
	const code = `function f(){ try { return g(); } catch (e: any) { return e.message; } }`;
	const migrated = migrationsOf(migrate(code, "ts"));
	assert.ok(
		migrated.some((entry: { pattern: string; replacement?: string; }) =>
			entry.pattern === "returning-try-catch" && entry.replacement?.includes("err: (e: any) =>")
		),
	);
});

test("analyze_usage: destructuring parameters bind their names in the function scope", () => {
	const objectPattern = `import { Deferred } from "@pplnd/core";
const load = ({ fetch }: { fetch: (u: string) => Promise<Response> }) => Deferred.from.Promise(fetch("/"));`;
	const arrayPattern = `import { Deferred } from "@pplnd/core";
const load = ([fetch]: [(u: string) => Promise<Response>]) => Deferred.from.Promise(fetch("/"));`;
	const restPattern = `import { Deferred } from "@pplnd/core";
const load = (...[fetch]: [(u: string) => Promise<Response>]) => Deferred.from.Promise(fetch("/"));`;
	const defaults = `import { Deferred } from "@pplnd/core";
const load = ({ fetch = (u: string) => Promise.resolve(new Response(u)) }: { fetch?: (u: string) => Promise<Response> }) => Deferred.from.Promise(fetch("/"));`;

	assert.deepEqual(findingsOf(analyzeUsage(objectPattern, "ts")), []);
	assert.deepEqual(findingsOf(analyzeUsage(arrayPattern, "ts")), []);
	assert.deepEqual(findingsOf(analyzeUsage(restPattern, "ts")), []);
	assert.deepEqual(findingsOf(analyzeUsage(defaults, "ts")), []);
});

test("analyze_usage: deeply nested source reports a failure instead of throwing", () => {
	// Babel exhausts the stack on deeply nested array literals, and that error carries no
	// position. The source is valid, so it must not be reported as a syntax error.
	const depth = 400;
	const code = `const x = ${"[".repeat(depth)}1${"]".repeat(depth)};`;
	const outcome = analyzeUsage(code, "ts");

	assert.equal(outcome.error?.code, "analysis_failed");
	assert.equal("line" in (outcome.error ?? {}), false);
});

test("migrate: deeply nested source reports a failure instead of throwing", () => {
	const depth = 400;
	const code = `const x = ${"[".repeat(depth)}1${"]".repeat(depth)};`;
	const outcome = migrate(code, "ts");

	assert.equal(outcome.error?.code, "analysis_failed");
});

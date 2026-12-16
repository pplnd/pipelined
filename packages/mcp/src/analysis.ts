import { parse } from "@babel/parser";

type Node = Record<string, unknown> & {
	readonly type: string;
	readonly start?: number | null;
	readonly end?: number | null;
	readonly loc?: { readonly start: { readonly line: number; readonly column: number; }; };
};

function isNode(value: unknown): value is Node {
	return value !== null && typeof value === "object" && "type" in value && typeof value.type === "string";
}

function visit(node: unknown, visitNode: (node: Node) => void): void {
	if (Array.isArray(node)) {
		for (const child of node) {
			visit(child, visitNode);
		}
	} else if (isNode(node)) {
		visitNode(node);
		for (const child of Object.values(node)) {
			visit(child, visitNode);
		}
	}
}

function identifier(value: unknown): string | undefined {
	return isNode(value) && value.type === "Identifier" && typeof value.name === "string" ? value.name : undefined;
}

function bindingNames(value: unknown, names: Set<string>): void {
	if (Array.isArray(value)) {
		value.forEach((item) => bindingNames(item, names));
	} else if (isNode(value)) {
		const name = identifier(value);
		if (name) {
			names.add(name);
		} else {
			bindingNames(value.left ?? value.argument ?? value.value ?? value.elements ?? value.properties, names);
		}
	}
}

const functionLike =
	/^(?:ArrowFunctionExpression|FunctionDeclaration|FunctionExpression|ObjectMethod|ClassMethod|ClassPrivateMethod)$/u;
const methodLike = /^(?:ObjectMethod|ClassMethod|ClassPrivateMethod)$/u;

// Names a scope introduces, ignoring anything declared inside nested functions: their bodies
// get scopes of their own.
function declaredNames(value: unknown, names: Set<string>): void {
	if (Array.isArray(value)) {
		value.forEach((item) => declaredNames(item, names));
		return;
	}
	if (!isNode(value)) {
		return;
	}
	if (value.type === "FunctionDeclaration" || value.type === "ClassDeclaration") {
		// The declaration binds its name in the enclosing scope; the body gets a scope of its own.
		bindingNames(value.id, names);
		return;
	}
	if (functionLike.test(value.type) || value.type === "ClassExpression") {
		return;
	}
	if (value.type === "CatchClause") {
		// The catch parameter lives in the catch scope, not in the enclosing block.
		return;
	}
	if (value.type === "VariableDeclarator") {
		bindingNames(value.id, names);
		return;
	}
	for (const child of Object.values(value)) {
		declaredNames(child, names);
	}
}

// Maps every node to the bindings visible at its position: module bindings plus every enclosing
// scope's declarations. A binding anywhere on that chain shadows an import for references inside it.
function buildScopes(program: unknown): ReadonlyMap<Node, ReadonlySet<string>> {
	const scopes = new Map<Node, ReadonlySet<string>>();
	const walk = (value: unknown, inherited: ReadonlySet<string>): void => {
		if (Array.isArray(value)) {
			value.forEach((item) => walk(item, inherited));
			return;
		}
		if (!isNode(value)) {
			return;
		}
		const scope = new Set(inherited);
		if (functionLike.test(value.type) || value.type === "ClassDeclaration" || value.type === "ClassExpression") {
			bindingNames(value.params, scope);
			if (!methodLike.test(value.type)) {
				bindingNames(value.id, scope);
			}
		}
		if (value.type === "Program" || value.type === "BlockStatement" || value.type === "StaticBlock") {
			for (const statement of value.body as readonly Node[]) {
				declaredNames(statement, scope);
			}
		}
		if (value.type === "CatchClause") {
			bindingNames(value.param, scope);
		}
		if (value.type === "ForStatement" || value.type === "ForOfStatement" || value.type === "ForInStatement") {
			declaredNames(value.left, scope);
		}
		scopes.set(value, scope);
		for (const child of Object.values(value)) {
			walk(child, scope);
		}
	};
	walk(program, new Set());
	return scopes;
}

type SourceError = { readonly message: string; readonly line: number; readonly column: number; };

// Babel reports positions 0-based for columns; findings elsewhere are 1-based.
// Recovery errors always carry a location.
function sourceErrors(errors: readonly { message: string; loc: { line: number; column: number; }; }[]): SourceError[] {
	return errors.map((error) => ({ message: error.message, line: error.loc.line, column: error.loc.column + 1 }));
}

function inspect(code: string, language: "ts" | "tsx") {
	try {
		// Semantic violations (duplicate bindings, top-level return) land in ast.errors instead
		// of throwing, so analysis still runs. Structural damage still throws and becomes a
		// syntax_error below.
		const tree = parse(code, {
			sourceType: "module",
			plugins: language === "tsx" ? ["typescript", "jsx"] : ["typescript"],
			errorRecovery: true,
		});
		const nodes: Node[] = [];
		const imports = new Map<string, string>();
		const reactImports = new Map<string, string>();
		for (const statement of tree.program.body) {
			if (statement.type !== "ImportDeclaration" || statement.importKind === "type") {
				continue;
			}
			const source = statement.source.value;
			const target = source === "@pplnd/core" ? imports : source === "react" ? reactImports : undefined;
			if (!target) {
				continue;
			}
			for (const entry of statement.specifiers) {
				if (entry.type === "ImportNamespaceSpecifier") {
					target.set(entry.local.name, "");
				} else if (entry.type === "ImportSpecifier" && entry.importKind !== "type") {
					target.set(entry.local.name, entry.imported.type === "Identifier" ? entry.imported.name : entry.imported.value);
				}
			}
		}
		visit(tree.program, (node) => {
			nodes.push(node);
		});
		return { nodes, imports, reactImports, scopes: buildScopes(tree.program), recovered: sourceErrors(tree.errors) };
	} catch (error) {
		const { loc, message } = error as { loc?: { line: number; column: number; }; message: string; };
		// A parser error carries a position. A stack exhaustion on deeply nested source does not,
		// and that source may be perfectly valid, so it is not reported as a syntax error.
		if (loc === undefined) {
			return { error: { code: "analysis_failed", message } };
		}
		return { error: { code: "syntax_error", message, line: loc.line, column: loc.column + 1 } };
	}
}

function pathTo(
	value: unknown,
	imports: ReadonlyMap<string, string>,
	scopes: ReadonlyMap<Node, ReadonlySet<string>>,
): string | undefined {
	const name = identifier(value);
	if (name && !(isNode(value) && scopes.get(value)?.has(name))) {
		return imports.get(name);
	}
	if (isNode(value) && value.type === "MemberExpression" && !value.computed) {
		const base = pathTo(value.object, imports, scopes);
		const member = identifier(value.property);
		if (base !== undefined && member !== undefined) {
			return base === "" ? member : `${base}.${member}`;
		}
	}
}

function returned(value: unknown): Node | undefined {
	if (!isNode(value)) {
		return undefined;
	}
	if (value.type === "BlockStatement" && Array.isArray(value.body) && value.body.length === 1) {
		const [statement] = value.body;
		return isNode(statement) && statement.type === "ReturnStatement" && isNode(statement.argument)
			? statement.argument
			: undefined;
	}
	return value.type !== "BlockStatement" ? value : undefined;
}

type StagedCall = { readonly path: string; readonly initial: unknown; readonly program: unknown; readonly node: Node; };

type Finding = {
	readonly code: string;
	readonly severity: "error" | "advice";
	readonly symbol: string;
	readonly guide: string;
	readonly location: { readonly line: number; readonly column: number; } | undefined;
	readonly message: string;
};

function location(node: Node) {
	return node.loc && { line: node.loc.start.line, column: node.loc.start.column + 1 };
}

// Follow const initializers through straightforward expressions in the same block.
// Limiting traversal to these expressions keeps nested scopes and their bindings independent.
// The same pass records two-stage State calls so a repeated computation must share one block.
function localInitializers(
	nodes: readonly Node[],
	imports: ReadonlyMap<string, string>,
	scopes: ReadonlyMap<Node, ReadonlySet<string>>,
) {
	const references = new Map<Node, Node>();
	const stateRuns: StagedCall[][] = [];
	for (const block of nodes) {
		if ((block.type !== "Program" && block.type !== "BlockStatement") || !Array.isArray(block.body)) { continue; }
		const bindings = new Map<string, Node>();
		const runs: StagedCall[] = [];
		const record = (expression: unknown): void => {
			if (!isNode(expression) || expression.type !== "CallExpression" || !isNode(expression.callee)) { return; }
			const stage = expression.callee;
			if (stage.type !== "CallExpression") { return; }
			const path = pathTo(stage.callee, imports, scopes);
			if (path !== "State.evaluate" && path !== "State.execute") { return; }
			runs.push({
				path,
				initial: (stage.arguments as readonly unknown[])[0],
				program: (expression.arguments as readonly unknown[])[0],
				node: expression,
			});
		};
		const resolve = (expression: unknown): void => {
			if (!isNode(expression)) { return; }
			const name = identifier(expression);
			const init = name && bindings.get(name);
			if (init) { references.set(expression, init); }
			if (expression.type === "CallExpression" && Array.isArray(expression.arguments)) {
				resolve(expression.callee);
				expression.arguments.forEach(resolve);
			} else if (expression.type === "MemberExpression") {
				resolve(expression.object);
			} else if (expression.type === "AwaitExpression") {
				resolve(expression.argument);
			}
		};
		for (const item of block.body as readonly Node[]) {
			const statement = item.type === "ExportNamedDeclaration" ? item.declaration : item;
			if (!isNode(statement)) { continue; }
			if (statement.type === "VariableDeclaration" && Array.isArray(statement.declarations)) {
				for (const declaration of statement.declarations) {
					if (!isNode(declaration) || !isNode(declaration.init)) { continue; }
					resolve(declaration.init);
					record(declaration.init);
					const name = identifier(declaration.id);
					if (name && statement.kind === "const") { bindings.set(name, declaration.init); }
				}
			} else {
				resolve(statement.expression ?? statement.argument);
				record(statement.expression);
			}
		}
		stateRuns.push(runs);
	}
	return { references, stateRuns };
}

// A promise rooted at fetch or Promise.reject can settle with a rejection that a Deferred
// cannot observe. A `.then` chain counts as unhandled only when it omits a rejection handler.
function rejectsOnItsOwn(value: Node, scopes: ReadonlyMap<Node, ReadonlySet<string>>): boolean {
	if (value.type !== "CallExpression" || !isNode(value.callee)) { return false; }
	const { callee } = value;
	if (identifier(callee) === "fetch") {
		return !scopes.get(value)?.has("fetch");
	}
	if (callee.type !== "MemberExpression" || callee.computed) { return false; }
	if (identifier(callee.property) === "then" && Array.isArray(value.arguments) && value.arguments.length === 1) {
		return isNode(callee.object) && rejectsOnItsOwn(callee.object, scopes);
	}
	return identifier(callee.object) === "Promise" && !scopes.get(value)?.has("Promise")
		&& identifier(callee.property) === "reject";
}

// Walks an effect body without entering nested functions: their callbacks run outside the
// effect, so a discarded subscription there is not this effect's leak.
function eachEffectNode(value: unknown, visitNode: (node: Node) => void): void {
	if (Array.isArray(value)) {
		value.forEach((item) => eachEffectNode(item, visitNode));
		return;
	}
	if (!isNode(value) || /(?:Function|Class)(?:Declaration|Expression)$|^ArrowFunctionExpression$/u.test(value.type)) {
		return;
	}
	visitNode(value);
	for (const child of Object.values(value)) {
		eachEffectNode(child, visitNode);
	}
}

function discardedTap(
	statement: Node,
	imports: ReadonlyMap<string, string>,
	scopes: ReadonlyMap<Node, ReadonlySet<string>>,
): Node | undefined {
	if (statement.type !== "ExpressionStatement" || !isNode(statement.expression)) { return undefined; }
	const { expression } = statement;
	if (expression.type !== "CallExpression" || !isNode(expression.callee)) { return undefined; }
	const { callee } = expression;
	if (callee.type !== "MemberExpression" || callee.computed || identifier(callee.property) !== "tap") {
		return undefined;
	}
	if (!isNode(callee.object) || callee.object.type !== "CallExpression") { return undefined; }
	const subscribe = callee.object;
	if (pathTo(subscribe.callee, imports, scopes) !== "EventBus.subscribe") { return undefined; }
	const subscribeArguments = subscribe.arguments as readonly Node[];
	const singleKey = subscribeArguments.length === 1
		|| (subscribeArguments.length === 2 && subscribeArguments[1]?.type === "StringLiteral");
	return singleKey ? expression : undefined;
}

function hasStateHook(table: unknown): boolean {
	if (!isNode(table) || table.type !== "ObjectExpression" || !Array.isArray(table.properties)) { return false; }
	return table.properties.some((state: unknown) => {
		if (
			!isNode(state) || !isNode(state.value) || state.value.type !== "ObjectExpression"
			|| !Array.isArray(state.value.properties)
		) { return false; }
		return state.value.properties.some((hook: unknown) => {
			if (!isNode(hook) || hook.computed || !isNode(hook.key)) { return false; }
			const key = identifier(hook.key) ?? hook.key.value;
			return (key === "entry" || key === "exit")
				&& (hook.type === "ObjectMethod"
					|| (isNode(hook.value)
						&& ["ArrowFunctionExpression", "FunctionExpression", "Identifier"].includes(hook.value.type)
						&& identifier(hook.value) !== "undefined"));
		});
	});
}

export function analyzeUsage(code: string, language: "ts" | "tsx") {
	const analysis = inspect(code, language);
	if ("error" in analysis) {
		return { error: analysis.error };
	}
	const { nodes, imports, reactImports, scopes } = analysis;
	const { references: initializers, stateRuns } = localInitializers(nodes, imports, scopes);
	// A reassigned binding is not the same input across two runs, even when its name matches.
	const mutatedNames = new Set<string>();
	for (const node of nodes) {
		if (node.type === "AssignmentExpression" && isNode(node.left)) {
			const name = identifier(node.left);
			if (name) { mutatedNames.add(name); }
		} else if (node.type === "UpdateExpression") {
			const name = identifier(node.argument);
			if (name) { mutatedNames.add(name); }
		}
	}
	const callName = (value: unknown) =>
		isNode(value) && value.type === "CallExpression" ? pathTo(value.callee, imports, scopes) : undefined;
	const origin = (value: unknown) => callName(isNode(value) ? initializers.get(value) ?? value : value);
	const sameStateInput = (left: unknown, right: unknown): boolean => {
		if (!isNode(left) || !isNode(right)) { return false; }
		const resolvedLeft = initializers.get(left) ?? left;
		const resolvedRight = initializers.get(right) ?? right;
		if (resolvedLeft === resolvedRight) { return true; }
		if (resolvedLeft.type === resolvedRight.type && "value" in resolvedLeft && "value" in resolvedRight) {
			return Object.is(resolvedLeft.value, resolvedRight.value);
		}
		const leftName = identifier(left);
		return leftName !== undefined && leftName === identifier(right) && !mutatedNames.has(leftName);
	};
	const findings: Finding[] = [];
	for (const runs of stateRuns) {
		const repeated = new Set<Node>();
		for (let index = 1; index < runs.length; index += 1) {
			const current = runs[index]!;
			for (let earlier = 0; earlier < index; earlier += 1) {
				const first = runs[earlier]!;
				if (first.path === current.path || repeated.has(current.node)) { continue; }
				if (!sameStateInput(first.initial, current.initial) || !sameStateInput(first.program, current.program)) {
					continue;
				}
				repeated.add(current.node);
				findings.push({
					code: "PPLND016",
					severity: "advice",
					symbol: "State.run",
					guide: "guides/state",
					location: location(current.node),
					message:
						"evaluate and execute each run the whole computation. Destructure State.run(initial)(program) once when both the value and the final state are needed.",
				});
			}
		}
	}
	for (const node of nodes) {
		if (node.type === "AwaitExpression") {
			const awaited = callName(node.argument);
			if (awaited === "EventBus.emit") {
				findings.push({
					code: "PPLND009",
					severity: "advice",
					symbol: awaited,
					guide: "guides/event-bus",
					location: location(node),
					message:
						"emit returns void after synchronous delivery. Awaiting it cannot tell you when an async subscriber finishes.",
				});
			}
			if (awaited === "Graph.run") {
				findings.push({
					code: "PPLND010",
					severity: "advice",
					symbol: awaited,
					guide: "guides/graph",
					location: location(node),
					message:
						"Graph.run(input) returns a function. Apply it to the graph before awaiting the outcome: await Graph.run(input)(graph).",
				});
			}
		}
		if (node.type !== "CallExpression" || !Array.isArray(node.arguments)) {
			continue;
		}
		const target = pathTo(node.callee, imports, scopes);
		const first: unknown = node.arguments[0];
		const { callee } = node;
		if (target === "Machine.to.reducer" && isNode(first)) {
			const machine = initializers.get(first) ?? first;
			const table = Array.isArray(machine.arguments) ? machine.arguments[0] : undefined;
			if (callName(machine) === "Machine.make" && isNode(table) && hasStateHook(initializers.get(table) ?? table)) {
				findings.push({
					code: "PPLND011",
					severity: "advice",
					symbol: target,
					guide: "guides/machine",
					location: location(node),
					message:
						"Reducer dispatch computes state without running this machine’s entry or exit hooks. Use Machine.interpret when dispatch should own those effects.",
				});
			}
		}
		const firstPipeStep = target === "pipe" ? node.arguments[1] : undefined;
		const typeArguments = node.typeParameters ?? node.typeArguments;
		if (
			target === "Json.parse" && isNode(typeArguments) && Array.isArray(typeArguments.params)
			&& isNode(typeArguments.params[0]) && typeArguments.params[0].type !== "TSUnknownKeyword"
		) {
			findings.push({
				code: "PPLND006",
				severity: "advice",
				symbol: target,
				guide: "guides/json",
				location: location(node),
				message:
					"A type argument trusts the JSON shape. For external text, parse as unknown and check the expected fields with a refinement.",
			});
		}
		if (
			isNode(callee) && callee.type === "MemberExpression" && !callee.computed && identifier(callee.property) === "run"
			&& origin(callee.object) === "RateLimiter.make" && isNode(first)
		) {
			const task = initializers.get(first) ?? first;
			const wrapsRetry = task.type === "CallExpression"
				&& (callName(task.callee) === "Task.Result.retry"
					|| (callName(task) === "pipe" && Array.isArray(task.arguments)
						&& callName(task.arguments.at(-1)) === "Task.Result.retry"));
			if (wrapsRetry) {
				findings.push({
					code: "PPLND007",
					severity: "advice",
					symbol: "RateLimiter.make",
					guide: "guides/rate-limiter",
					location: location(node),
					message:
						"One permit covers this retry sequence. If the provider counts each outbound attempt, acquire a permit inside the retried task.",
				});
			}
		}
		if (
			origin(first) === "These.make.both"
			&& (callName(callee) === "These.chainSecond" || callName(firstPipeStep) === "These.chainSecond")
		) {
			findings.push({
				code: "PPLND008",
				severity: "advice",
				symbol: "These.chainSecond",
				guide: "guides/these",
				location: location(node),
				message:
					"Chaining the second side of Both replaces the existing first value. Use mapSecond if that value must survive the transformation.",
			});
		}
		if (!isNode(first)) {
			continue;
		}
		if (pathTo(node.callee, reactImports, scopes) === "useEffect") {
			eachEffectNode(first.body, (candidate) => {
				const tap = discardedTap(candidate, imports, scopes);
				if (tap) {
					findings.push({
						code: "PPLND017",
						severity: "advice",
						symbol: "useEventBus",
						guide: "guides/event-bus",
						location: location(tap),
						message:
							"Effect cleanup never runs because the unsubscribe function is discarded. Return it from the effect, or use useEventBus for one event key in a component.",
					});
				}
			});
		}
		if (!target) {
			continue;
		}
		if (
			target === "Deferred.from.Promise" && isNode(first) && first.type === "CallExpression"
			&& rejectsOnItsOwn(first, scopes)
		) {
			findings.push({
				code: "PPLND012",
				severity: "error",
				symbol: "Deferred.from.Promise",
				guide: "guides/deferred",
				location: location(first),
				message:
					"Deferred.from.Promise expects a promise that cannot reject. This request can reject and leaves the Deferred unsettled. Use Task.Result.tryCatch when the caller must handle the failure.",
			});
		}
		if (
			target === "Deferred.race" && first.type === "ArrayExpression" && Array.isArray(first.elements)
			&& first.elements.length === 0
		) {
			findings.push({
				code: "PPLND013",
				severity: "advice",
				symbol: "Deferred.race",
				guide: "guides/deferred",
				location: location(node),
				message: "Racing an empty array leaves the Deferred pending forever because no candidate can settle it.",
			});
		}
		if (
			target === "Bool.from.truthy" && first.type === "StringLiteral" && typeof first.value === "string"
			&& ["false", "0", "no", "off", "null", "undefined", "nan"].includes(first.value.trim().toLowerCase())
		) {
			findings.push({
				code: "PPLND014",
				severity: "advice",
				symbol: "Bool.from.string",
				guide: "guides/bool",
				location: location(first),
				message:
					"This string is truthy in JavaScript, so the result is true. To read configuration text, use Bool.from.string, which returns None for text it does not recognize.",
			});
		}
		if (
			target === "BigNum.from.number" && first.type === "CallExpression" && identifier(first.callee) === "Number"
			&& !(isNode(first.callee) && scopes.get(first.callee)?.has("Number"))
		) {
			findings.push({
				code: "PPLND015",
				severity: "advice",
				symbol: "BigNum.from.string",
				guide: "guides/bignum",
				location: location(first),
				message:
					"Converting text through number returns None once the integer leaves the safe range. Use BigNum.from.string for integer text so the whole value survives.",
			});
		}
		if (target === "Task.Result.tryCatch") {
			const isEagerFetch = first.type === "CallExpression" && identifier(first.callee) === "fetch"
				&& !scopes.get(first)?.has("fetch");
			const isEagerPromise = first.type === "NewExpression" && identifier(first.callee) === "Promise"
				&& !scopes.get(first)?.has("Promise");
			if (isEagerFetch || isEagerPromise) {
				findings.push({
					code: "PPLND001",
					severity: "error",
					message: "Pass a function that starts the work. The Promise has already started when it is passed directly.",
					symbol: target,
					guide: "guides/task",
					location: location(first),
				});
			}
			const body = returned(first.body);
			if (
				(first.type === "ArrowFunctionExpression" || first.type === "FunctionExpression") && Array.isArray(first.params)
				&& identifier(first.params[0]) && body?.type === "CallExpression" && identifier(body.callee) === "fetch"
				&& !scopes.get(body)?.has("fetch") && Array.isArray(body.arguments) && body.arguments.length === 1
			) {
				findings.push({
					code: "PPLND003",
					severity: "advice",
					message:
						"The callback accepts the task signal. Pass it into fetch options if this request should cancel with the task.",
					symbol: target,
					guide: "guides/op",
					location: location(body),
				});
			}
		}
		if (
			(target === "Result.map" || target === "Task.Result.map")
			&& (first.type === "ArrowFunctionExpression" || first.type === "FunctionExpression")
		) {
			const body = returned(first.body);
			const nested = body?.type === "CallExpression" ? pathTo(body.callee, imports, scopes) : undefined;
			const container = target === "Result.map" ? "Result" : "Task.Result";
			if (nested === `${container}.make.ok` || nested === `${container}.make.err`) {
				findings.push({
					code: "PPLND005",
					severity: "advice",
					message: "This mapper returns another container. Use chain when the caller should receive one failure channel.",
					symbol: `${container}.chain`,
					guide: target === "Result.map" ? "guides/result" : "guides/task",
					location: location(node),
				});
			}
		}
		if (
			target === "Task.make" && first.type === "CallExpression" && identifier(first.callee) === "fetch"
			&& !scopes.get(first)?.has("fetch")
		) {
			findings.push({
				code: "PPLND002",
				severity: "advice",
				message:
					"Task.make stores the already-started Promise as a value. For lazy work with a typed failure, start fetch inside Task.Result.tryCatch.",
				symbol: "Task.Result.tryCatch",
				guide: "guides/task",
				location: location(first),
			});
		}
		if (
			target === "Result.make.ok" && first.type === "CallExpression" && isNode(first.callee)
			&& first.callee.type === "CallExpression" && pathTo(first.callee.callee, imports, scopes) === "Result.getOrElse"
		) {
			findings.push({
				code: "PPLND004",
				severity: "advice",
				message:
					"Unwrapping with a fallback and wrapping again erases the original failure. If that recovery is intentional, express it with Result.recover.",
				symbol: "Result.recover",
				guide: "guides/result",
				location: location(node),
			});
		}
	}
	return { findings };
}

export function migrate(code: string, language: "ts" | "tsx") {
	const analysis = inspect(code, language);
	if ("error" in analysis) {
		return { error: analysis.error };
	}
	// Rewriting code the parser could only partially recover produces invalid output.
	if (analysis.recovered.length > 0) {
		const first = analysis.recovered[0]!;
		return { error: { code: "syntax_error", message: first.message, line: first.line, column: first.column } };
	}
	const text = (node: Node) => code.slice(node.start as number, node.end as number);
	// Moving a return into a generic callback loses any enclosing contextual return type.
	// A function declaration with an inferred return type has no such context.
	const inferredReturns = new Set<Node>();
	for (const node of analysis.nodes) {
		if (node.type === "FunctionDeclaration" && !node.returnType && isNode(node.body) && Array.isArray(node.body.body)) {
			for (const statement of node.body.body) {
				if (isNode(statement) && statement.type === "TryStatement") {
					inferredReturns.add(statement);
				}
			}
		}
	}
	const migrations = [];
	for (const node of analysis.nodes) {
		if (node.type === "LogicalExpression" && node.operator === "??" && isNode(node.left) && isNode(node.right)) {
			let suspended = false;
			visit(node.right, (item) => {
				if (item.type === "AwaitExpression" || item.type === "YieldExpression") {
					suspended = true;
				}
			});
			if (!suspended) {
				migrations.push({
					pattern: "nullish-fallback",
					message: "Use Maybe when this value needs to compose with other optional operations. The fallback stays lazy.",
					imports: ["Maybe", "pipe"],
					replacement: `pipe(Maybe.from.nullable((${text(node.left)})), Maybe.getOrElse(() => (${text(node.right)})))`,
					guide: "guides/maybe",
					location: location(node),
				});
			}
		}
		if (node.type === "TryStatement" && isNode(node.handler) && !node.finalizer) {
			const body = returned(node.block);
			const fallback = returned(node.handler.body);
			const caught = identifier(node.handler.param);
			let suspended = false;
			visit([body, fallback], (item) => {
				if (item.type === "AwaitExpression" || item.type === "YieldExpression") {
					suspended = true;
				}
			});
			if (inferredReturns.has(node) && body && fallback && !suspended && (!node.handler.param || caught)) {
				// Preserve an explicit catch-parameter annotation (e.g. `e: any`): the moved
				// handler must keep the same type or its body stops compiling under `unknown`.
				const errParam = isNode(node.handler.param) && node.handler.param.typeAnnotation
					? text(node.handler.param)
					: caught ?? "";
				migrations.push({
					pattern: "returning-try-catch",
					message:
						"Translate a throwing boundary into Result, then choose the fallback with matchValue, whose handlers may return different types.",
					imports: ["Result"],
					replacement: `return Result.matchValue(Result.tryCatch(() => (${
						text(body)
					}), { onError: (cause) => cause }), { ok: (value) => value, err: (${errParam}) => (${text(fallback)}) });`,
					guide: "guides/result",
					location: location(node),
				});
			} else {
				migrations.push({
					pattern: "try-catch",
					message:
						"Use Result.tryCatch for a synchronous throwing boundary or Task.Result.tryCatch for lazy async work. Keep cleanup around the same lifetime.",
					imports: [],
					guide: "guides/result",
					location: location(node),
				});
			}
		}
	}
	return { migrations };
}

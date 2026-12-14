import { normalize, relative, sep } from "node:path";
import ts from "typescript-5.5";
import type { ApiEntry } from "../src/snapshot.ts";

const publicName = /^[a-z_$][\w$]*$/iu;
const format = ts.TypeFormatFlags.NoTruncation;

function namedTypeDeclarations(symbol: ts.Symbol): string[] {
	return (symbol.getDeclarations() ?? []).filter((declaration) =>
		ts.isTypeAliasDeclaration(declaration) || ts.isInterfaceDeclaration(declaration)
	).map((declaration) => declaration.getText());
}

export function indexApi(entryPath: string, root: string, sourceDirectory?: string): readonly ApiEntry[] {
	const program = ts.createProgram([entryPath], {
		noEmit: true,
		allowImportingTsExtensions: true,
		module: sourceDirectory === undefined ? ts.ModuleKind.NodeNext : ts.ModuleKind.ESNext,
		moduleResolution: sourceDirectory === undefined ? ts.ModuleResolutionKind.NodeNext : ts.ModuleResolutionKind.Bundler,
		target: ts.ScriptTarget.ES2022,
		lib: ["lib.esnext.d.ts", "lib.dom.d.ts"],
		types: [],
		skipLibCheck: true,
	});
	const file = program.getSourceFile(entryPath);
	const checker = program.getTypeChecker();
	const exported = file && checker.getSymbolAtLocation(file);
	if (!file || !exported) {
		throw new Error(`Cannot read package exports from ${entryPath}`);
	}

	const entries: ApiEntry[] = [];
	const isPackageFile = (declaration: ts.Declaration): boolean => {
		const sourceFile = declaration.getSourceFile();
		return sourceDirectory === undefined
			? sourceFile === file
			: normalize(sourceFile.fileName).startsWith(sourceDirectory + sep);
	};
	const resolveAlias = (symbol: ts.Symbol): ts.Symbol =>
		symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol;

	function visit(
		id: string,
		importName: string,
		typeSymbol: ts.Symbol | undefined,
		valueSymbol: ts.Symbol | undefined,
		ancestors: ReadonlySet<ts.Type>,
	): void {
		const declaration = typeSymbol?.getDeclarations()?.[0] ?? valueSymbol?.valueDeclaration;
		if (!declaration) {
			return;
		}

		const location = valueSymbol?.valueDeclaration;
		const valueType = valueSymbol && location && checker.getTypeOfSymbolAtLocation(valueSymbol, location);
		const signatures = valueType?.getCallSignatures() ?? [];
		const typeMembers = new Map<string, ts.Symbol>();
		const valueMembers = new Map<string, ts.Symbol>();
		if (typeSymbol && typeSymbol.flags & ts.SymbolFlags.Module) {
			for (const member of checker.getExportsOfModule(typeSymbol)) {
				typeMembers.set(member.getName(), resolveAlias(member));
			}
		}
		if (valueType && valueType.flags & ts.TypeFlags.Object && !signatures.length && !ancestors.has(valueType)) {
			for (const member of checker.getPropertiesOfType(valueType)) {
				if (member.valueDeclaration && isPackageFile(member.valueDeclaration)) {
					valueMembers.set(member.getName(), member);
				}
			}
		}

		const names = [...new Set([...typeMembers.keys(), ...valueMembers.keys()])].filter((name) => publicName.test(name))
			.sort();
		const declarations = typeSymbol ? namedTypeDeclarations(typeSymbol) : [];
		if (valueType && !names.length && !signatures.length) {
			declarations.push(checker.typeToString(valueType, location, format));
		}
		const documentation = [
			...new Set(
				[...(typeSymbol ? [typeSymbol] : []), ...(valueSymbol ? [valueSymbol] : []), ...signatures].map((item) =>
					ts.displayPartsToString(item.getDocumentationComment(checker))
				).filter(Boolean),
			),
		].join("\n\n");
		entries.push({
			symbol: id,
			importName,
			declarations,
			signatures: signatures.map((signature) => checker.signatureToString(signature, location, format)),
			documentation,
			members: names.map((name) => `${id}.${name}`),
			source: {
				path: relative(root, declaration.getSourceFile().fileName).split(sep).join("/"),
				line: declaration.getSourceFile().getLineAndCharacterOfPosition(declaration.getStart()).line + 1,
			},
		});

		const nextAncestors = valueType ? new Set([...ancestors, valueType]) : ancestors;
		for (const name of names) {
			visit(`${id}.${name}`, importName, typeMembers.get(name), valueMembers.get(name), nextAncestors);
		}
	}

	for (
		const symbol of checker.getExportsOfModule(exported).sort((left, right) =>
			left.getName().localeCompare(right.getName(), "en")
		)
	) {
		const name = symbol.getName();
		const resolved = resolveAlias(symbol);
		visit(name, name, resolved, resolved, new Set());
	}
	if (entries.length === 0) {
		throw new Error(`No public symbols resolved from ${entryPath}`);
	}
	return entries;
}

export function referencedSymbols(code: string, filename: string, packageName: string): ReadonlySet<string> {
	const source = ts.createSourceFile(filename, code, ts.ScriptTarget.Latest, true);
	const imports = new Map<string, string>();
	const namespaces = new Set<string>();
	for (const statement of source.statements) {
		if (
			ts.isImportDeclaration(statement) && ts.isStringLiteral(statement.moduleSpecifier)
			&& statement.moduleSpecifier.text === packageName
		) {
			const bindings = statement.importClause?.namedBindings;
			if (bindings && ts.isNamedImports(bindings)) {
				for (const item of bindings.elements) {
					imports.set(item.name.text, item.propertyName?.text ?? item.name.text);
				}
			} else if (bindings && ts.isNamespaceImport(bindings)) {
				namespaces.add(bindings.name.text);
			}
		}
	}

	const visited = new Set<string>();
	function publicPath(node: ts.Node): string | undefined {
		if (ts.isIdentifier(node)) {
			return imports.get(node.text);
		}
		if (ts.isPropertyAccessExpression(node) || ts.isQualifiedName(node)) {
			const expression = ts.isPropertyAccessExpression(node) ? node.expression : node.left;
			const member = ts.isPropertyAccessExpression(node) ? node.name : node.right;
			if (ts.isIdentifier(expression) && namespaces.has(expression.text)) {
				return member.text;
			}
			const parent = publicPath(expression);
			return parent && `${parent}.${member.text}`;
		}
	}

	function visit(node: ts.Node): void {
		// Import declarations name symbols without using them; only references count.
		if (ts.isImportDeclaration(node)) {
			return;
		}
		const symbol = publicPath(node);
		if (symbol) {
			visited.add(symbol);
		}
		ts.forEachChild(node, visit);
	}
	ts.forEachChild(source, visit);
	return visited;
}

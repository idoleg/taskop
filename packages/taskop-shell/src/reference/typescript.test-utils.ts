import path from 'node:path';

import ts from 'typescript';

// A copy of this file lives in `taskop-operations/src/reference/`: the packages share no test helpers at runtime,
// and `typescript` must not reach a public entry.

/** A JSDoc block's text without its `*` margin: the description and the bodies of its `@example` tags. */
export interface DocComment {
	readonly text: string;
	readonly examples: readonly string[];
}

/** A code example to type-check: `label` names it in the errors (`AptApi.packages`). */
export interface CodeExample {
	readonly label: string;
	readonly code: string;
}

const TagPattern = /^@(\w+)\s?(.*)$/;
const ExampleFunctionHeader = 'export async function example(): Promise<void> {';

/** A path as the compiler writes file names: with forward slashes on every system. */
export const toPosixPath = (filePath: string): string => filePath.split(path.sep).join('/');

/** The text with `\n` line ends: a checkout with CRLF must give the same reference. */
export const normalizeNewlines = (text: string): string => text.replaceAll('\r\n', '\n');

const formatDiagnostic = (diagnostic: ts.Diagnostic): string => {
	const message = ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n');

	if (diagnostic.file === undefined || diagnostic.start === undefined) {
		return message;
	}

	const { line } = diagnostic.file.getLineAndCharacterOfPosition(diagnostic.start);

	return `${diagnostic.file.fileName}:${line + 1}: ${message}`;
};

const moduleSpecifiers = (sourceFile: ts.SourceFile): string[] =>
	sourceFile.statements.flatMap((statement) => {
		const isModuleStatement = ts.isImportDeclaration(statement) || ts.isExportDeclaration(statement);
		const specifier = isModuleStatement ? statement.moduleSpecifier : undefined;

		return specifier !== undefined && ts.isStringLiteral(specifier) ? [specifier.text] : [];
	});

// Imports the compiler could not resolve: a type of such a module silently becomes `any` in the reference.
// `node:*` and the like are no files: they are declared as ambient modules.
const unresolvedModules = (program: ts.Program, sourceDirectory: string): string[] => {
	const ambientModules = new Set(program.getTypeChecker().getAmbientModules().map((symbol) => symbol.getName().replaceAll('"', '')));
	const isResolved = (specifier: string, fileName: string): boolean =>
		ambientModules.has(specifier)
		|| ts.resolveModuleName(specifier, fileName, program.getCompilerOptions(), ts.sys).resolvedModule !== undefined;

	return program
		.getSourceFiles()
		.filter(({ fileName }) => fileName.startsWith(sourceDirectory))
		.flatMap((sourceFile) =>
			moduleSpecifiers(sourceFile)
				.filter((specifier) => !isResolved(specifier, sourceFile.fileName))
				.map((specifier) => `${sourceFile.fileName}: cannot resolve ${specifier}`));
};

/**
 * A program of the package's sources by its `tsconfig.json`, starting from `entry` and the files it imports. Throws
 * on errors of the entry and on imports the compiler cannot resolve: the reference would show broken types.
 */
export const createPackageProgram = (packageRoot: string, entry: string): ts.Program => {
	const configPath = path.join(packageRoot, 'tsconfig.json');
	const config: unknown = ts.readConfigFile(configPath, (file) => ts.sys.readFile(file)).config;
	const { options } = ts.parseJsonConfigFileContent(config, ts.sys, packageRoot);
	const entryPath = toPosixPath(path.join(packageRoot, entry));
	const program = ts.createProgram({ rootNames: [entryPath], options });
	const entryFile = program.getSourceFile(entryPath);
	const problems = [
		...program.getOptionsDiagnostics(),
		...program.getGlobalDiagnostics(),
		...program.getSyntacticDiagnostics(entryFile),
		...program.getSemanticDiagnostics(entryFile),
	]
		.map((diagnostic) => formatDiagnostic(diagnostic))
		.concat(unresolvedModules(program, toPosixPath(path.join(packageRoot, 'src'))));

	if (problems.length > 0) {
		throw new Error(`the program of ${entry} has errors:\n${problems.join('\n')}`);
	}

	return program;
};

/** Symbols exported by the package's entry point, with aliases resolved to their declarations. */
export const readEntryExports = (program: ts.Program, entryPath: string): ts.Symbol[] => {
	const checker = program.getTypeChecker();
	const entryFile = program.getSourceFile(toPosixPath(entryPath));
	const moduleSymbol = entryFile ? checker.getSymbolAtLocation(entryFile) : undefined;

	if (!moduleSymbol) {
		throw new Error(`no module symbol for ${entryPath}`);
	}

	return checker.getExportsOfModule(moduleSymbol).map((symbol) => resolveSymbol(checker, symbol));
};

export const resolveSymbol = (checker: ts.TypeChecker, symbol: ts.Symbol): ts.Symbol =>
	((symbol.flags & ts.SymbolFlags.Alias) !== 0 ? checker.getAliasedSymbol(symbol) : symbol);

const trimEmptyLines = (lines: readonly string[]): string[] => {
	const start = lines.findIndex((line) => line.trim() !== '');
	const end = lines.findLastIndex((line) => line.trim() !== '');

	return start === -1 ? [] : lines.slice(start, end + 1);
};

const lastDoc = (node: ts.Node): ts.JSDoc | undefined => ts.getJSDocCommentsAndTags(node).filter((item) => ts.isJSDoc(item)).at(-1);

// The raw comment, not the compiler's view of it: that one loses the indentation of the code in `@example`.
const commentLines = (doc: ts.JSDoc): string[] =>
	normalizeNewlines(doc.getText())
		.replace(/^\/\*\*/, '')
		.replace(/\*\/$/, '')
		.split('\n')
		.map((line, index) => (index === 0 ? line.trim() : line.replace(/^\s*\* ?/, '').trimEnd()));

/** The JSDoc block right before a declaration; `undefined` when there is none (a `//` comment does not count). */
export const readDocComment = (node: ts.Node): DocComment | undefined => {
	const doc = lastDoc(node);

	if (!doc) {
		return undefined;
	}

	const sections: { tag: string; lines: string[] }[] = [{ tag: '', lines: [] }];

	commentLines(doc).forEach((line) => {
		const tag = TagPattern.exec(line);

		if (tag) {
			sections.push({ tag: tag[1], lines: [tag[2]] });
		} else {
			sections.at(-1)?.lines.push(line);
		}
	});

	const [description, ...tags] = sections;

	return {
		text: trimEmptyLines(description.lines).join('\n'),
		examples: tags
			.filter(({ tag }) => tag === 'example')
			.map(({ lines }) => trimEmptyLines(lines).join('\n')),
	};
};

/** The source text of a node with `\n` line ends. */
export const nodeText = (node: ts.Node): string => normalizeNewlines(node.getText());

//// Examples

// The body of an async function: `export` of a declaration in an example would not compile there.
const exampleSource = (prelude: string, code: string): string =>
	`${prelude}\n\n${ExampleFunctionHeader}\n${code.replaceAll(/^export /gm, '')}\n}\n`;

/**
 * Type-checks code examples, each as the body of an async function after `prelude`, in a file of `directory` that
 * exists only in memory. Gives an error per problem: the label of the example, its line and the message.
 */
export const checkExamples = (
	program: ts.Program,
	directory: string,
	prelude: string,
	examples: readonly CodeExample[],
): string[] => {
	const options: ts.CompilerOptions = {
		...program.getCompilerOptions(),
		noEmit: true,
		noUnusedLocals: false,
		noUnusedParameters: false,
	};
	const sources = new Map(examples.map((example, index) => [
		toPosixPath(path.join(directory, `reference-example-${index}.ts`)),
		{ example, text: exampleSource(prelude, example.code) },
	]));
	const firstLine = prelude.split('\n').length + 2;
	const defaultHost = ts.createCompilerHost(options);
	const host: ts.CompilerHost = {
		...defaultHost,
		fileExists: (fileName) => sources.has(fileName) || defaultHost.fileExists(fileName),
		readFile: (fileName) => sources.get(fileName)?.text ?? defaultHost.readFile(fileName),
		getSourceFile: (fileName, languageVersion, onError) => {
			const source = sources.get(fileName);

			if (source) {
				return ts.createSourceFile(fileName, source.text, languageVersion);
			}

			return defaultHost.getSourceFile(fileName, languageVersion, onError);
		},
	};
	const examplesProgram = ts.createProgram({ rootNames: [...sources.keys()], options, host, oldProgram: program });

	return [...sources].flatMap(([fileName, { example }]) => {
		const sourceFile = examplesProgram.getSourceFile(fileName);

		return [...examplesProgram.getSyntacticDiagnostics(sourceFile), ...examplesProgram.getSemanticDiagnostics(sourceFile)]
			.map((diagnostic) => {
				const message = ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n');
				const line = sourceFile && diagnostic.start !== undefined
					? sourceFile.getLineAndCharacterOfPosition(diagnostic.start).line - firstLine + 1
					: 0;

				return `${example.label}, line ${line}: ${message}`;
			});
	});
};

//// Types

const referencedName = (node: ts.Node): ts.Node | undefined => {
	if (ts.isTypeReferenceNode(node)) {
		return node.typeName;
	}

	if (ts.isExpressionWithTypeArguments(node)) {
		return node.expression;
	}

	return undefined;
};

/** An interface or a type alias of the package: its name and its source text with the JSDoc. */
export interface TypeDeclaration {
	readonly name: string;
	readonly text: string;
}

/**
 * Collects the package's own interfaces and type aliases a type uses, with the ones they use in turn, as source text
 * with their JSDoc. Types of other packages and the `excluded` names are left out; the excluded ones met are in `skipped`.
 */
export class TypeDeclarationCollector {
	readonly declarations: TypeDeclaration[] = [];
	readonly skipped = new Set<string>();
	private readonly seen = new Set<ts.Declaration>();
	private readonly checker: ts.TypeChecker;
	private readonly sourceDirectory: string;
	private readonly excluded: ReadonlySet<string>;

	public constructor(checker: ts.TypeChecker, sourceDirectory: string, excluded: ReadonlySet<string>) {
		this.checker = checker;
		this.sourceDirectory = toPosixPath(sourceDirectory);
		this.excluded = excluded;
	}

	public fromType(type: ts.Type): void {
		const symbol = type.aliasSymbol ?? type.getSymbol();

		if (symbol) {
			this.fromSymbol(symbol);
		}

		if (type.isUnionOrIntersection()) {
			type.types.forEach((member) => this.fromType(member));
		}

		const typeArguments = type.aliasTypeArguments ?? (this.isReference(type) ? this.checker.getTypeArguments(type) : []);

		typeArguments.forEach((argument) => this.fromType(argument));
	}

	public fromNode(node: ts.Node): void {
		const name = referencedName(node);

		if (name) {
			const symbol = this.checker.getSymbolAtLocation(name);

			if (symbol) {
				this.fromSymbol(symbol);
			}
		}

		ts.forEachChild(node, (child) => this.fromNode(child));
	}

	private isReference(type: ts.Type): type is ts.TypeReference {
		return (type.flags & ts.TypeFlags.Object) !== 0 && ((type as ts.ObjectType).objectFlags & ts.ObjectFlags.Reference) !== 0;
	}

	private fromSymbol(symbol: ts.Symbol): void {
		const resolved = resolveSymbol(this.checker, symbol);
		const declarations = (resolved.getDeclarations() ?? [])
			.filter((declaration) => ts.isInterfaceDeclaration(declaration) || ts.isTypeAliasDeclaration(declaration))
			.filter((declaration) => declaration.getSourceFile().fileName.startsWith(this.sourceDirectory));

		if (declarations.length === 0) {
			return;
		}

		if (this.excluded.has(resolved.getName())) {
			this.skipped.add(resolved.getName());

			return;
		}

		declarations.forEach((declaration) => this.add(declaration));
	}

	private add(declaration: ts.InterfaceDeclaration | ts.TypeAliasDeclaration): void {
		if (this.seen.has(declaration)) {
			return;
		}

		this.seen.add(declaration);

		const doc = lastDoc(declaration);

		this.declarations.push({
			name: declaration.name.text,
			text: doc ? `${nodeText(doc)}\n${nodeText(declaration)}` : nodeText(declaration),
		});
		ts.forEachChild(declaration, (child) => this.fromNode(child));
	}
}

//// Thrown codes

const NotFollowedFilePattern = /\.(test|fake|test-utils)\.ts$/;

type InterfaceMember = ts.MethodSignature | ts.PropertySignature;

const isInterfaceMember = (node: ts.Node): node is InterfaceMember => ts.isPropertySignature(node) || ts.isMethodSignature(node);

const isFunctionLike = (node: ts.Node): boolean =>
	ts.isFunctionDeclaration(node)
	|| ts.isMethodDeclaration(node)
	|| ts.isClassDeclaration(node)
	|| ts.isConstructorDeclaration(node)
	|| ts.isGetAccessorDeclaration(node)
	|| ts.isFunctionExpression(node)
	|| ts.isArrowFunction(node);

// `new X('code', …)` or `super('code', …)`: the code is the first argument, as with every `TaskopError` of the packages.
const constructedCode = (node: ts.Node): string | undefined => {
	const isSuperCall = ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.SuperKeyword;
	const first = ts.isNewExpression(node) || isSuperCall ? node.arguments?.[0] : undefined;

	return first !== undefined && ts.isStringLiteralLike(first) ? first.text : undefined;
};

// `api.member(…)`: a member of an options object that is only read leads to no literal that set it.
const isCalledMember = (identifier: ts.Identifier): boolean => {
	const access = identifier.parent;

	return ts.isPropertyAccessExpression(access)
		&& access.name === identifier
		&& ts.isCallExpression(access.parent)
		&& access.parent.expression === access;
};

const calleeName = (node: ts.Node | undefined): string | undefined =>
	(node !== undefined && ts.isCallExpression(node) && ts.isIdentifier(node.expression) ? node.expression.text : undefined);

const enclosingFunction = (node: ts.Node): ts.SignatureDeclaration | undefined => {
	const { parent } = node;

	if (ts.isSourceFile(parent)) {
		return undefined;
	}

	return ts.isFunctionLike(parent) ? parent : enclosingFunction(parent);
};

// `return defineOperation(…, { key, … })` in a function returning `LocalOnePassword`: the literal is typed by a type
// parameter of the call, the members it implements are those of the declared return type.
const returnTypeNodeOf = (literal: ts.ObjectLiteralExpression): ts.TypeNode | undefined => {
	const call = literal.parent;

	if (!ts.isCallExpression(call) || !call.arguments.includes(literal)) {
		return undefined;
	}

	const container = call.parent;

	if (ts.isArrowFunction(container) && container.body === call) {
		return container.type;
	}

	return ts.isReturnStatement(container) ? enclosingFunction(container)?.type : undefined;
};

const propertyName = (property: ts.ObjectLiteralElementLike): string | undefined => {
	const { name } = property;

	return name !== undefined && (ts.isIdentifier(name) || ts.isStringLiteral(name)) ? name.text : undefined;
};

/** What `ThrownCodeCollector` does not follow. */
export interface ThrownCodeOptions {
	// declarations under these directories: their codes are common to everything
	readonly skippedDirectories?: readonly string[];
	// a variable made by a call of these (`defineOperation`): a call of its API goes to the member called instead
	readonly opaqueCallees?: readonly string[];
}

/**
 * The error codes code can throw: `new X('code', …)` and `super('code', …)` with one of `codes` first, in the given
 * nodes and in the declarations of the package they refer to, transitively (what they import and call). A member of
 * an interface leads to the object literals that implement it.
 */
export class ThrownCodeCollector {
	private readonly program: ts.Program;
	private readonly checker: ts.TypeChecker;
	private readonly sourceDirectory: string;
	private readonly codes: readonly string[];
	private readonly knownCodes: ReadonlySet<string>;
	private readonly skippedDirectories: readonly string[];
	private readonly opaqueCallees: ReadonlySet<string>;
	private implementations: Map<InterfaceMember, ts.Node[]> | undefined;

	public constructor(program: ts.Program, sourceDirectory: string, codes: readonly string[], options: ThrownCodeOptions = {}) {
		const { skippedDirectories = [], opaqueCallees = [] } = options;

		this.program = program;
		this.checker = program.getTypeChecker();
		this.sourceDirectory = toPosixPath(sourceDirectory);
		this.codes = codes;
		this.knownCodes = new Set(codes);
		this.skippedDirectories = skippedDirectories.map((directory) => toPosixPath(directory));
		this.opaqueCallees = new Set(opaqueCallees);
	}

	/** The codes the nodes can throw, in the order of `codes`. */
	public codesOf(nodes: readonly ts.Node[]): string[] {
		const found = new Set<string>();
		const followed = new Set<ts.Node>();
		const follow = (node: ts.Node): void => {
			if (!followed.has(node)) {
				followed.add(node);
				walk(node);
			}
		};
		const walk = (node: ts.Node): void => {
			if (ts.isTypeNode(node) || ts.isInterfaceDeclaration(node) || ts.isTypeAliasDeclaration(node) || ts.isImportDeclaration(node)) {
				return;
			}

			const code = constructedCode(node);

			if (code !== undefined && this.knownCodes.has(code)) {
				found.add(code);
			}

			if (ts.isIdentifier(node)) {
				this.declarationsOf(node)
					.filter((declaration) => !isInterfaceMember(declaration) || isCalledMember(node))
					.forEach((declaration) => this.bodiesOf(declaration).forEach((body) => follow(body)));
			}

			ts.forEachChild(node, walk);
		};

		nodes.forEach((node) => follow(node));

		return this.codes.filter((code) => found.has(code));
	}

	/** Object literal members typed with the interface member: what calling it runs. */
	public implementationsOf(member: InterfaceMember): readonly ts.Node[] {
		if (this.implementations === undefined) {
			this.implementations = this.findImplementations();
		}

		return this.implementations.get(member) ?? [];
	}

	private isFollowed(node: ts.Node): boolean {
		const { fileName } = node.getSourceFile();

		return fileName.startsWith(this.sourceDirectory)
			&& !NotFollowedFilePattern.test(fileName)
			&& !this.skippedDirectories.some((directory) => fileName.startsWith(directory));
	}

	private declarationsOf(identifier: ts.Identifier): ts.Declaration[] {
		const { parent } = identifier;
		const symbol = ts.isShorthandPropertyAssignment(parent) && parent.name === identifier
			? this.checker.getShorthandAssignmentValueSymbol(parent)
			: this.checker.getSymbolAtLocation(identifier);

		if (!symbol) {
			return [];
		}

		return (resolveSymbol(this.checker, symbol).getDeclarations() ?? []).filter((declaration) => this.isFollowed(declaration));
	}

	private bodiesOf(declaration: ts.Declaration): readonly ts.Node[] {
		if (ts.isVariableDeclaration(declaration) || ts.isPropertyDeclaration(declaration)) {
			const callee = calleeName(declaration.initializer);
			const isOpaque = callee !== undefined && this.opaqueCallees.has(callee);

			return declaration.initializer && !isOpaque ? [declaration.initializer] : [];
		}

		if (ts.isPropertyAssignment(declaration)) {
			return [declaration.initializer];
		}

		if (isInterfaceMember(declaration)) {
			return this.implementationsOf(declaration);
		}

		return isFunctionLike(declaration) ? [declaration] : [];
	}

	private findImplementations(): Map<InterfaceMember, ts.Node[]> {
		const implementations = new Map<InterfaceMember, ts.Node[]>();
		const record = (literal: ts.ObjectLiteralExpression): void => {
			const contextual = this.checker.getContextualType(literal);
			const returnTypeNode = returnTypeNodeOf(literal);
			const types = [
				...contextual?.isUnion() ? contextual.types : [contextual],
				returnTypeNode ? this.checker.getTypeFromTypeNode(returnTypeNode) : undefined,
			];

			literal.properties.forEach((property) => {
				const name = propertyName(property);
				const body = ts.isPropertyAssignment(property) ? property.initializer : property;

				if (name === undefined || ts.isSpreadAssignment(property)) {
					return;
				}

				types
					.flatMap((type) => type?.getProperty(name)?.getDeclarations() ?? [])
					.filter((declaration) => isInterfaceMember(declaration))
					.forEach((member) => implementations.set(member, [...implementations.get(member) ?? [], body]));
			});
		};
		const visit = (node: ts.Node): void => {
			if (ts.isObjectLiteralExpression(node)) {
				record(node);
			}

			ts.forEachChild(node, visit);
		};

		this.program
			.getSourceFiles()
			.filter((sourceFile) => this.isFollowed(sourceFile))
			.forEach((sourceFile) => visit(sourceFile));

		return implementations;
	}
}

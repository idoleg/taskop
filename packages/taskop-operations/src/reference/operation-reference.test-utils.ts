import path from 'node:path';

import ts from 'typescript';

import { codeBlock, compareNames, HeadingSlugger, inlineCode } from './markdown.test-utils.ts';
import {
	checkExamples,
	createPackageProgram,
	nodeText,
	normalizeNewlines,
	readDocComment,
	readEntryExports,
	resolveSymbol,
	ThrownCodeCollector,
	toPosixPath,
	TypeDeclarationCollector,
} from './typescript.test-utils.ts';
import type { CodeExample, DocComment, TypeDeclaration } from './typescript.test-utils.ts';

export interface OperationErrorSource {
	readonly code: string;
	readonly details: string;
	// the `//` comment of the code in the map
	readonly note: string | undefined;
}

/** What a reader needs to call something: its signatures as calls, its own types and what it throws. */
export interface CallableSource {
	readonly name: string;
	readonly doc: DocComment | undefined;
	// as a task writes the call: `await apt(ctx).update(options?: AptUpdateOptions): Promise<StepResult>`
	readonly signatures: readonly string[];
	// the package's own types of the parameters, the result and the error details not shown earlier in the operation
	readonly typeDeclarations: readonly TypeDeclaration[];
	// the ones shown earlier in the operation: a link instead
	readonly typeLinks: readonly string[];
	// `undefined` — not told here: the operation itself, a factory (its API tells them) or an error class
	readonly errors: readonly OperationErrorSource[] | undefined;
}

/** An interface a user of the operation calls: what `apt(ctx)` gives, or what a secret source factory returns. */
export interface ApiInterfaceSource {
	readonly name: string;
	readonly doc: DocComment | undefined;
	// `PreflightCheck`: the bases of the interface, their members from other packages are described there
	readonly heritage: readonly string[];
	// what the calls start with: `apt(ctx)`, `localOnePassword`, `localOnePassword(ctx)`
	readonly receiver: string;
	// how the receiver is had: the call of the operation itself, a factory's result, or a call of another receiver
	readonly origin: ReceiverOrigin;
	// its own members and the ones inherited from interfaces of this package
	readonly members: readonly CallableSource[];
}

export type ReceiverOrigin
	= | { readonly kind: 'operation' }
		| { readonly kind: 'factory'; readonly factory: string }
		| { readonly kind: 'call' };

/** One folder of `src`: what it exports, the API of its operation and the codes no method of the package throws. */
export interface OperationSource {
	readonly folder: string;
	// the operation itself first, then the helpers it exports
	readonly values: readonly CallableSource[];
	readonly interfaces: readonly ApiInterfaceSource[];
	// types of the operation's API reached from no method: of the calls of its interfaces
	readonly otherTypes: readonly TypeDeclaration[];
	readonly unattributedErrors: readonly OperationErrorSource[];
}

/** What `readOperationSources` read: the operations, the error codes of no folder and the problems of the examples. */
export interface OperationSources {
	readonly operations: readonly OperationSource[];
	readonly orphanErrorCodes: readonly string[];
	// codes of `OperationsErrorDetails` no method or helper of the package throws
	readonly unattributedErrorCodes: readonly string[];
	// `@example` blocks that do not compile: the member and the error of TypeScript
	readonly exampleErrors: readonly string[];
}

const ErrorDetailsTypeName = 'OperationsErrorDetails';
const ErrorCodePattern = /^operations\.([a-z-]+)\./;
const SharedFolder = 'shared';
const OperationFactory = 'defineOperation';
const CoreModule = 'taskop-core';
const EmptyDetails = 'Empty';
const DestructuredParameterName = 'options';
const TypeFormat = ts.TypeFormatFlags.NoTruncation | ts.TypeFormatFlags.UseAliasDefinedOutsideCurrentScope;

// What every `@example` may use besides the exports of the package and of taskop-core: the task's `ctx`, and the
// sources and values the examples of secret sources and files refer to as declared elsewhere in the config.
const ExampleDeclarations = [
	`import { readFileSync } from 'node:fs';`,
	'declare const ctx: ChangeContext;',
	'declare const secrets: LocalOnePassword;',
	'declare const hostSecrets: RemoteOnePassword;',
	'declare const nginxConfig: string;',
];

//// Sources

const isDefineOperationCall = (node: ts.Node | undefined): boolean =>
	node !== undefined
	&& ts.isCallExpression(node)
	&& ts.isIdentifier(node.expression)
	&& node.expression.text === OperationFactory;

const isOperation = (symbol: ts.Symbol): boolean => {
	const declaration = symbol.valueDeclaration;

	return declaration !== undefined && ts.isVariableDeclaration(declaration) && isDefineOperationCall(declaration.initializer);
};

const singleLine = (text: string): string =>
	normalizeNewlines(text)
		.replaceAll(/\s*\n\s*/g, ' ')
		.replaceAll(/;\s*}/g, ' }')
		.replaceAll(/\{\s*/g, '{ ');

const lowerFirst = (text: string): string => `${text.charAt(0).toLowerCase()}${text.slice(1)}`;

const lineComment = (node: ts.Node): string | undefined => {
	const sourceText = node.getSourceFile().getFullText();
	const comments = (ts.getLeadingCommentRanges(sourceText, node.getFullStart()) ?? [])
		.filter(({ kind }) => kind === ts.SyntaxKind.SingleLineCommentTrivia)
		.map(({ pos, end }) => sourceText.slice(pos, end).replace(/^\/\/\s?/, '').trimEnd());

	return comments.length > 0 ? comments.join(' ') : undefined;
};

interface ErrorEntry {
	readonly domain: string | undefined;
	readonly member: ts.PropertySignature & { readonly type: ts.TypeNode };
	readonly source: OperationErrorSource;
}

const readErrors = (entryExports: readonly ts.Symbol[]): ErrorEntry[] => {
	const declaration = entryExports.find((symbol) => symbol.getName() === ErrorDetailsTypeName)?.getDeclarations()?.[0];

	if (!declaration || !ts.isTypeAliasDeclaration(declaration) || !ts.isTypeLiteralNode(declaration.type)) {
		throw new Error(`${ErrorDetailsTypeName} is not a type literal exported from the entry`);
	}

	return declaration.type.members.flatMap((member) => {
		if (!ts.isPropertySignature(member) || member.type === undefined || !ts.isStringLiteral(member.name)) {
			return [];
		}

		const code = member.name.text;
		const details = singleLine(member.type.getText()).replaceAll('readonly ', '');

		return [{
			domain: ErrorCodePattern.exec(code)?.[1],
			member: member as ErrorEntry['member'],
			source: { code, details, note: lineComment(member) },
		}];
	});
};

const firstDeclaration = (symbol: ts.Symbol): ts.Declaration | undefined => symbol.getDeclarations()?.[0];

const folderOf = (sourceDirectory: string, declaration: ts.Declaration): string =>
	path.posix.relative(sourceDirectory, declaration.getSourceFile().fileName).split('/')[0];

const isApiMember = (declaration: ts.Declaration): declaration is ts.MethodSignature | ts.PropertySignature =>
	ts.isPropertySignature(declaration) || ts.isMethodSignature(declaration);

interface FoundInterface {
	readonly declaration: ts.InterfaceDeclaration;
	readonly receiver: string;
	readonly origin: ReceiverOrigin;
}

// What is read of one callable before its types are collected: the types to expand and the errors it throws.
interface CallableParts {
	readonly name: string;
	readonly doc: DocComment | undefined;
	readonly signatures: readonly string[];
	readonly types: readonly ts.Type[];
	readonly errors: readonly ErrorEntry[] | undefined;
}

type CollectCallable = (parts: CallableParts) => CallableSource;

class OperationReader {
	private readonly checker: ts.TypeChecker;
	private readonly sourceDirectory: string;
	private readonly errors: readonly ErrorEntry[];
	private readonly thrown: ThrownCodeCollector;

	public constructor(program: ts.Program, sourceDirectory: string, errors: readonly ErrorEntry[]) {
		this.checker = program.getTypeChecker();
		this.sourceDirectory = sourceDirectory;
		this.errors = errors;
		this.thrown = new ThrownCodeCollector(program, sourceDirectory, errors.map(({ source }) => source.code), {
			opaqueCallees: [OperationFactory],
		});
	}

	public read(folder: string, symbols: readonly ts.Symbol[]): Omit<OperationSource, 'unattributedErrors'> {
		const valueSymbols = symbols
			.filter((symbol) => symbol.valueDeclaration !== undefined)
			.toSorted((left, right) => Number(!isOperation(left)) - Number(!isOperation(right)));
		const found = this.interfacesOf(valueSymbols);
		const interfaceNames = new Set(found.map(({ declaration }) => declaration.name.text));
		// the types shown so far in the operation, in the order of the reference
		const shown = new Set<string>();
		const collect: CollectCallable = ({ name, doc, signatures, types, errors }) => {
			const collector = new TypeDeclarationCollector(this.checker, this.sourceDirectory, new Set([...interfaceNames, ...shown]));

			types.forEach((type) => collector.fromType(type));
			errors?.forEach(({ member }) => collector.fromNode(member.type));
			collector.declarations.forEach((declaration) => shown.add(declaration.name));

			return {
				name,
				doc,
				signatures,
				typeDeclarations: collector.declarations,
				typeLinks: [...collector.skipped].filter((skipped) => shown.has(skipped)),
				errors: errors?.map(({ source }) => source),
			};
		};
		const values = valueSymbols.map((symbol) => this.readValue(symbol, collect));
		const interfaces = found.map((item) => this.readInterface(item, collect));
		const others = new TypeDeclarationCollector(this.checker, this.sourceDirectory, new Set([...interfaceNames, ...shown]));

		found.forEach(({ declaration }) => {
			declaration.members.filter((member) => ts.isCallSignatureDeclaration(member)).forEach((member) => others.fromNode(member));
		});

		return { folder, values, interfaces, otherTypes: others.declarations };
	}

	private signaturesOf(symbol: ts.Symbol): readonly ts.Signature[] {
		const type = this.checker.getTypeOfSymbol(symbol);

		return [...type.getCallSignatures(), ...type.getConstructSignatures()];
	}

	private errorsThrownBy(nodes: readonly ts.Node[]): ErrorEntry[] {
		const codes = new Set(this.thrown.codesOf(nodes));

		return this.errors.filter(({ source }) => codes.has(source.code));
	}

	private typeText(type: ts.Type): string {
		return this.checker.typeToString(type, undefined, TypeFormat);
	}

	// As written in an interface of the package; the checker's types for a value: `apt` is an instance of a generic
	// `defineOperation`, whose declaration says `Context`.
	private parameterText(parameter: ts.Symbol, isWritten: boolean): string {
		const declaration = parameter.valueDeclaration;

		if (declaration === undefined || !ts.isParameter(declaration)) {
			return `${parameter.getName()}: ${this.typeText(this.checker.getTypeOfSymbol(parameter))}`;
		}

		const name = ts.isIdentifier(declaration.name) ? declaration.name.text : DestructuredParameterName;
		const rest = declaration.dotDotDotToken ? '...' : '';
		const isOptional = declaration.questionToken !== undefined || declaration.initializer !== undefined;
		const checkedType = this.checker.getTypeOfSymbol(parameter);
		const type = isWritten && declaration.type
			? singleLine(nodeText(declaration.type))
			: this.typeText(isOptional ? this.checker.getNonNullableType(checkedType) : checkedType);

		return `${rest}${name}${isOptional ? '?' : ''}: ${type}`;
	}

	private returnText(signature: ts.Signature, isWritten: boolean): string {
		const returnNode = signature.getDeclaration()?.type;

		return isWritten && returnNode ? singleLine(nodeText(returnNode)) : this.typeText(this.checker.getReturnTypeOfSignature(signature));
	}

	// `<Value>(condition: …, options?: WaitOptions): Promise<Value>`, a destructured parameter named `options`.
	private formatSignature(signature: ts.Signature, isWritten: boolean, withReturn = true): string {
		const typeParameters = (signature.getTypeParameters() ?? [])
			.map((parameter) => parameter.getSymbol()?.getDeclarations()?.[0])
			.flatMap((declaration) => (declaration ? [nodeText(declaration)] : []));
		const generics = typeParameters.length > 0 ? `<${typeParameters.join(', ')}>` : '';
		const parameters = signature.getParameters().map((parameter) => this.parameterText(parameter, isWritten)).join(', ');

		return withReturn ? `${generics}(${parameters}): ${this.returnText(signature, isWritten)}` : `${generics}(${parameters})`;
	}

	private isPromise(signature: ts.Signature): boolean {
		return this.checker.getReturnTypeOfSignature(signature).getSymbol()?.getName() === 'Promise';
	}

	private signatureTypes(signatures: readonly ts.Signature[], withReturn: boolean): ts.Type[] {
		return signatures.flatMap((signature) => [
			...signature.getParameters().map((parameter) => this.checker.getTypeOfSymbol(parameter)),
			...withReturn ? [this.checker.getReturnTypeOfSignature(signature)] : [],
		]);
	}

	private readValue(symbol: ts.Symbol, collect: CollectCallable): CallableSource {
		const name = symbol.getName();
		const declaration = firstDeclaration(symbol);
		const type = this.checker.getTypeOfSymbol(symbol);
		const doc = declaration ? readDocComment(declaration) : undefined;

		if (declaration && ts.isClassDeclaration(declaration)) {
			const heritage = (declaration.heritageClauses ?? []).map((clause) => ` ${nodeText(clause)}`).join('');
			const constructs = type.getConstructSignatures();
			const signatures = [
				`class ${name}${heritage}`,
				...constructs.map((signature) => `new ${name}${this.formatSignature(signature, false, false)}`),
			];

			return collect({ name, doc, signatures, types: this.signatureTypes(constructs, false), errors: undefined });
		}

		const calls = type.getCallSignatures();
		const returnsApi = calls.some((signature) => this.returnedInterfaces(signature).length > 0);
		// a factory's API tells its errors; a helper is called by the task itself
		const isHelper = !isOperation(symbol) && !returnsApi;

		return collect({
			name,
			doc,
			signatures: calls.map((signature) => `${name}${this.formatSignature(signature, false)}`),
			types: this.signatureTypes(calls, isHelper),
			errors: isHelper && declaration ? this.errorsThrownBy([declaration]) : undefined,
		});
	}

	private returnedInterfaces(signature: ts.Signature): ts.InterfaceDeclaration[] {
		const returned = this.checker.getReturnTypeOfSignature(signature);
		const types = returned.isUnion() ? returned.types : [returned];

		return types
			.flatMap((type) => type.getSymbol()?.getDeclarations() ?? [])
			.filter((declaration) => ts.isInterfaceDeclaration(declaration))
			.filter((declaration) => declaration.getSourceFile().fileName.startsWith(this.sourceDirectory));
	}

	private callText(receiver: string, signature: ts.Signature): string {
		const names = signature.getParameters().map((parameter) => this.parameterText(parameter, false).split(/[?:]/)[0]);

		return `${receiver}(${names.join(', ')})`;
	}

	// What calling the values gives, and what calling that gives in turn: `createOnePassword` → `LocalOnePassword` →
	// `LocalOnePasswordApi`, each with the receiver a task calls it on. An operation without such an interface is an
	// error: its API would be missing.
	private interfacesOf(valueSymbols: readonly ts.Symbol[]): FoundInterface[] {
		const found = new Map<ts.InterfaceDeclaration, FoundInterface>();
		const visit = (item: FoundInterface): void => {
			if (found.has(item.declaration)) {
				return;
			}

			found.set(item.declaration, item);
			this.checker
				.getTypeAtLocation(item.declaration)
				.getCallSignatures()
				.forEach((signature) => this.returnedInterfaces(signature).forEach((declaration) => visit({
					declaration,
					receiver: this.callText(item.receiver, signature),
					origin: { kind: 'call' },
				})));
		};

		valueSymbols.forEach((symbol) => {
			const operation = isOperation(symbol);

			const returned = this.signaturesOf(symbol).flatMap((signature) =>
				this.returnedInterfaces(signature).map((declaration): FoundInterface => ({
					declaration,
					receiver: operation ? this.callText(symbol.getName(), signature) : lowerFirst(declaration.name.text),
					origin: operation ? { kind: 'operation' } : { kind: 'factory', factory: symbol.getName() },
				})));

			if (operation && returned.length === 0) {
				throw new Error(`the operation ${symbol.getName()} returns no interface of the package: its API cannot be described`);
			}

			returned.forEach((item) => visit(item));
		});

		return [...found.values()];
	}

	private readInterface({ declaration, receiver, origin }: FoundInterface, collect: CollectCallable): ApiInterfaceSource {
		const members = this.checker
			.getPropertiesOfType(this.checker.getTypeAtLocation(declaration))
			.flatMap((property) => {
				const member = firstDeclaration(property);

				return member !== undefined && isApiMember(member) && member.getSourceFile().fileName.startsWith(this.sourceDirectory)
					? [{ property, member }]
					: [];
			})
			.map(({ property, member }) => {
				const name = property.getName();
				const type = this.checker.getTypeOfSymbolAtLocation(property, member);
				const calls = type.getCallSignatures();
				const signatures = calls.length === 0
					? [`${receiver}.${name}: ${this.typeText(type)}`]
					: calls.map((signature) => {
						const prefix = this.isPromise(signature) ? 'await ' : '';

						return `${prefix}${receiver}.${name}${this.formatSignature(signature, true)}`;
					});
				const types = calls.length === 0 ? [type] : this.signatureTypes(calls, true);

				return collect({
					name,
					doc: readDocComment(member),
					signatures,
					types,
					errors: this.errorsThrownBy(this.thrown.implementationsOf(member)),
				});
			});

		return {
			name: declaration.name.text,
			doc: readDocComment(declaration),
			heritage: (declaration.heritageClauses ?? []).flatMap((clause) => clause.types.map((type) => nodeText(type))),
			receiver,
			origin,
			members,
		};
	}
}

//// Examples

interface ModuleExport {
	readonly name: string;
	readonly isValue: boolean;
}

const moduleExports = (program: ts.Program, fileName: string): ModuleExport[] => {
	const checker = program.getTypeChecker();
	const sourceFile = program.getSourceFile(fileName);
	const moduleSymbol = sourceFile ? checker.getSymbolAtLocation(sourceFile) : undefined;

	if (!moduleSymbol) {
		throw new Error(`no module symbol for ${fileName}`);
	}

	return checker.getExportsOfModule(moduleSymbol).map((symbol) => ({
		name: symbol.getName(),
		isValue: (resolveSymbol(checker, symbol).flags & ts.SymbolFlags.Value) !== 0,
	}));
};

const importLine = (exports: readonly ModuleExport[], specifier: string): string => {
	const names = exports.map(({ name, isValue }) => (isValue ? name : `type ${name}`));

	return `import { ${names.join(', ')} } from '${specifier}';`;
};

// The exports of the package and of taskop-core under their own names, as a config file imports them.
const examplePrelude = (program: ts.Program, entryPath: string): string => {
	const coreFile = ts.resolveModuleName(CoreModule, entryPath, program.getCompilerOptions(), ts.sys).resolvedModule?.resolvedFileName;

	if (coreFile === undefined) {
		throw new Error(`${CoreModule} is not resolved from ${entryPath}`);
	}

	const ownExports = moduleExports(program, entryPath);
	const ownNames = new Set(ownExports.map(({ name }) => name));
	const coreExports = moduleExports(program, toPosixPath(coreFile)).filter(({ name }) => !ownNames.has(name));

	return [
		importLine(ownExports, './index.ts'),
		importLine(coreExports, CoreModule),
		...ExampleDeclarations,
	].join('\n');
};

const examplesOf = (operations: readonly Omit<OperationSource, 'unattributedErrors'>[]): CodeExample[] =>
	operations.flatMap(({ values, interfaces }) => [
		...values.flatMap(({ name, doc }) => (doc?.examples ?? []).map((code) => ({ label: name, code }))),
		...interfaces.flatMap(({ name, members }) =>
			members.flatMap((member) => (member.doc?.examples ?? []).map((code) => ({ label: `${name}.${member.name}`, code })))),
	]);

const thrownCodes = (operation: Omit<OperationSource, 'unattributedErrors'>): string[] =>
	[...operation.values, ...operation.interfaces.flatMap(({ members }) => members)]
		.flatMap(({ errors }) => (errors ?? []).map(({ code }) => code));

/** The operations of the package by the folders of `src`, read from the exports of its entry; examples type-checked. */
export const readOperationSources = (packageRoot: string): OperationSources => {
	const sourceDirectory = toPosixPath(path.join(packageRoot, 'src'));
	const entryPath = `${sourceDirectory}/index.ts`;
	const program = createPackageProgram(packageRoot, 'src/index.ts');
	const entryExports = readEntryExports(program, entryPath);
	const errors = readErrors(entryExports);
	const exportsByFolder = new Map<string, ts.Symbol[]>();

	entryExports.forEach((symbol) => {
		const declaration = firstDeclaration(symbol);

		// types of `taskop-shell` the operations re-export are described there
		if (declaration?.getSourceFile().fileName.startsWith(sourceDirectory)) {
			const folder = folderOf(sourceDirectory, declaration);

			exportsByFolder.set(folder, [...exportsByFolder.get(folder) ?? [], symbol]);
		}
	});

	const folders = [...exportsByFolder.keys()].filter((folder) => folder !== SharedFolder).toSorted(compareNames);
	const reader = new OperationReader(program, sourceDirectory, errors);
	const read = folders.map((folder) => reader.read(folder, exportsByFolder.get(folder) ?? []));
	const thrown = new Set(read.flatMap((operation) => thrownCodes(operation)));
	const operations = read.map((operation) => ({
		...operation,
		unattributedErrors: errors
			.filter(({ domain, source }) => domain === operation.folder && !thrown.has(source.code))
			.map(({ source }) => source),
	}));

	return {
		operations,
		orphanErrorCodes: errors
			.filter(({ domain }) => domain === undefined || !folders.includes(domain))
			.map(({ source }) => source.code),
		unattributedErrorCodes: operations.flatMap(({ unattributedErrors }) => unattributedErrors.map(({ code }) => code)),
		exampleErrors: checkExamples(program, sourceDirectory, examplePrelude(program, entryPath), examplesOf(read)),
	};
};

//// Rendering

const renderExamples = (doc: DocComment | undefined): string[] =>
	(doc?.examples ?? []).flatMap((example) => ['', 'Example:', '', codeBlock(example, 'ts')]);

const renderDoc = (doc: DocComment | undefined): string[] => (doc?.text ? ['', doc.text] : []);

const renderError = ({ code, details, note }: OperationErrorSource): string => {
	const shape = details === EmptyDetails ? 'no details' : inlineCode(details);

	return note === undefined ? `${inlineCode(code)} ${shape}` : `${inlineCode(code)} ${shape} — ${note}`;
};

const renderErrors = (errors: readonly OperationErrorSource[] | undefined): string[] => {
	if (errors === undefined) {
		return [];
	}

	if (errors.length === 0) {
		return ['', 'Errors: none of its own.'];
	}

	if (errors.length === 1) {
		return ['', `Errors: ${renderError(errors[0])}.`];
	}

	return ['', 'Errors:', '', ...errors.map((error) => `- ${renderError(error)}`)];
};

const typeText = ({ text }: TypeDeclaration): string => text.replaceAll(/^export /gm, '');

const ReferenceIntro = [
	'# `taskop-operations` operations',
	'',
	'Generated from the code by `src/reference/reference.test.ts`; do not edit it by hand. Describe a method in the JSDoc',
	'of its `*Api` interface (and `@example` where the usage is not obvious), then run `vitest -u` in the package: the test',
	'fails while this file differs from the code. Every `@example` is type-checked against the package.',
	'',
	'An operation is a `defineOperation` of `taskop-core`: a task calls it with its context and calls a method of what it',
	'gives — `await apt(ctx).packages([\'curl\'])`. Methods that change the host are steps: they return a `StepResult`',
	'(`changed` or `ok`), and `--check` only reports what they would change. Secret sources (`createEnvSecrets`,',
	'`createOnePassword`) are created once in the config and give keys to tasks.',
	'',
	'Under every method: the call, the package\'s own types it takes and gives (a type shown earlier in the operation is a',
	'link), and the codes it throws itself, as `TaskopError`s with their details: an `OperationError`, or a class of its own',
	'(`WaitTimeoutError`). Any method may also fail with errors of the commands it runs: `CommandFailedError` and',
	'`MissingProgramsError` of `taskop-core`, `OutputFormatError` of `taskop-shell`; those packages describe them',
	'and the types of theirs the signatures use.',
].join('\n');

interface RenderedSection {
	readonly text: string;
	// the line of the table of contents
	readonly link: string;
}

const receiverIntro = (api: ApiInterfaceSource): string | undefined => {
	const doc = api.doc?.text;
	const heritage = api.heritage.length > 0 ? `Extends ${api.heritage.map((name) => inlineCode(name)).join(', ')}.` : undefined;
	let origin: string | undefined;

	if (api.origin.kind === 'factory') {
		origin = `${inlineCode(api.receiver)} below is what ${inlineCode(api.origin.factory)} returns (${inlineCode(api.name)}).`;
	}

	if (api.origin.kind === 'call') {
		origin = `${inlineCode(api.receiver)} gives ${inlineCode(api.name)}.`;
	}

	const parts = [origin, doc, heritage].filter((part) => part !== undefined);

	return parts.length > 0 ? parts.join(' ') : undefined;
};

// The anchors are taken in the order of the headings: GitHub numbers a repeated one by its position in the document.
class OperationReferenceWriter {
	private readonly slugger = new HeadingSlugger();
	// where each type of the current operation is shown
	private typeOwners = new Map<string, string>();

	public constructor() {
		this.slugger.slug('Contents');
	}

	public operation(operation: OperationSource): RenderedSection {
		const folderSlug = this.slugger.slug(operation.folder);

		this.typeOwners = new Map();

		const values = operation.values.flatMap((value) => [...this.callable(value, folderSlug, false).slice(1), '']);
		const interfaces = operation.interfaces.map((api) => this.apiInterface(api));
		const otherTypesCode = codeBlock(operation.otherTypes.map((declaration) => typeText(declaration)).join('\n\n'), 'ts');
		const otherTypes = operation.otherTypes.length > 0 ? ['Other types of the API:', '', otherTypesCode, ''] : [];
		const unattributed = operation.unattributedErrors.length > 0
			? ['Errors no method throws by the code read:', '', ...operation.unattributedErrors.map((error) => `- ${renderError(error)}`)]
			: [];
		const text = [
			`## ${operation.folder}`,
			'',
			...values,
			...interfaces.flatMap(({ text: section }) => [section, '']),
			...otherTypes,
			...unattributed,
		];

		return {
			text: text.join('\n').trimEnd(),
			link: `- [${operation.folder}](#${folderSlug}): ${interfaces.flatMap(({ link }) => (link === '' ? [] : [link])).join(', ')}`,
		};
	}

	// The call with its types and the description — under a heading the description goes first — then the errors and
	// the examples.
	private callable(source: CallableSource, slug: string, isDocFirst: boolean): string[] {
		const links = source.typeLinks.map((name) => {
			const owner = this.typeOwners.get(name);

			return owner === undefined ? inlineCode(name) : `[${inlineCode(name)}](#${owner})`;
		});

		source.typeDeclarations.forEach(({ name }) => this.typeOwners.set(name, slug));

		const code = [source.signatures.join('\n'), ...source.typeDeclarations.map((declaration) => typeText(declaration))].join('\n\n');
		const call = [codeBlock(code, 'ts'), ...links.length > 0 ? ['', `Types above: ${links.join(', ')}.`] : []];
		const head = isDocFirst ? [...renderDoc(source.doc), '', ...call] : ['', ...call, ...renderDoc(source.doc)];

		return [...head, ...renderErrors(source.errors), ...renderExamples(source.doc)];
	}

	private apiInterface(api: ApiInterfaceSource): RenderedSection {
		const intro = receiverIntro(api);
		const members = api.members.map((member) => this.member(api, member));
		const text = [
			...intro === undefined ? [] : [intro, ''],
			members.map(({ text: section }) => section).join('\n\n'),
		];

		return {
			text: text.join('\n'),
			link: members.map(({ link }) => link).join(', '),
		};
	}

	private member(api: ApiInterfaceSource, member: CallableSource): RenderedSection {
		const heading = `${api.receiver}.${member.name}`;
		const slug = this.slugger.slug(heading);
		const label = api.origin.kind === 'operation' ? member.name : heading;
		const text = [`### ${inlineCode(heading)}`, ...this.callable(member, slug, true)];

		return { text: text.join('\n'), link: `[${inlineCode(label)}](#${slug})` };
	}
}

/** The whole `REFERENCE.md`: an operation per folder, with its API, types and errors, and a table of contents. */
export const renderOperationReference = ({ operations }: OperationSources): string => {
	const writer = new OperationReferenceWriter();
	const sections = operations.map((operation) => writer.operation(operation));
	const contents = sections.map(({ link }) => link).join('\n');

	return `${[ReferenceIntro, '## Contents', contents, ...sections.map(({ text }) => text)].join('\n\n')}\n`;
};

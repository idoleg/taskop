import path from 'node:path';

import ts from 'typescript';

import type { FixtureStream } from '../testing.ts';

import { codeBlock, compareNames, HeadingSlugger, inlineCode, truncateText } from './markdown.test-utils.ts';
import {
	createPackageProgram,
	nodeText,
	normalizeNewlines,
	readDocComment,
	readEntryExports,
	ThrownCodeCollector,
	toPosixPath,
	TypeDeclarationCollector,
} from './typescript.test-utils.ts';
import type { DocComment, TypeDeclaration } from './typescript.test-utils.ts';

/** A code of `ShellErrorDetails` and the shape of its own details. */
export interface ShellErrorSource {
	readonly code: string;
	// `undefined` — no details of its own
	readonly details: string | undefined;
}

/** A `defineCommand` export of the package as the compiler sees it. */
export interface CommandSource {
	readonly exportName: string;
	// the folder under `src/commands`: the group of the command in the reference
	readonly folder: string;
	// from the package root, with forward slashes: `src/commands/df/df.ts`
	readonly sourcePath: string;
	readonly doc: DocComment | undefined;
	// the name of the parameter of `build`; `args` when it is destructured
	readonly argsName: string;
	// `undefined` — `build` takes no arguments
	readonly argsType: string | undefined;
	readonly resultType: string;
	readonly hasParse: boolean;
	// the package's own types of the arguments and the result not shown earlier in the folder, with the types they use
	readonly typeDeclarations: readonly TypeDeclaration[];
	// the ones shown earlier in the folder: a link instead
	readonly typeLinks: readonly string[];
	// what `build` and `parse` throw, through what they call in the package
	readonly errors: readonly ShellErrorSource[];
}

/** A run of the command on a fixture: the script and what `parse` made of the output. */
export interface CommandExample {
	readonly fixture: string;
	readonly commandLine: string;
	readonly stream: FixtureStream;
	readonly exitCode: number;
	// given in `ReferenceExamples`: the usage shows them instead of the parameter
	readonly args?: unknown;
	readonly result?: unknown;
}

/** What the reference shows of a command: the facts of the runtime object and the example, or why there is none. */
export interface CommandFacts {
	readonly name: string;
	readonly readOnly: boolean;
	readonly programs: readonly string[];
	readonly exitCodes: readonly number[];
	readonly secretStdout: boolean;
	readonly example: CommandExample | string;
}

/** What `readCommandSources` read: the commands and the codes of `ShellErrorDetails` no command throws. */
export interface CommandSources {
	readonly commands: readonly CommandSource[];
	readonly unattributedErrorCodes: readonly string[];
}

// Described once in the intro instead of under every command that uses them.
const CommonTypes: ReadonlySet<string> = new Set(['CommandOutput', 'RawShell']);
const ErrorDetailsTypeName = 'ShellErrorDetails';
const OutputDetailsPattern = /^OutputFormatDetails(?:<(.*)>)?$/s;
// `rawShell` checks every value it puts into a script and every place of one in a template: its codes are common to
// all commands, told once in the intro, and its code is not followed.
const CommonErrorDirectory = 'src/shell';
const CommonErrorCodePattern = /^shell\.(?:value|interpolation)\./;
const TypeFormat = ts.TypeFormatFlags.NoTruncation | ts.TypeFormatFlags.UseAliasDefinedOutsideCurrentScope;
const DefaultArgsName = 'args';
const MaxScriptLines = 3;
const MaxScriptWidth = 100;
const MaxResultLines = 8;
const MaxLineWidth = 120;
const MaxPrimitiveItems = 8;
const MaxObjectItems = 2;
const MaxStringLength = 120;
const JsonIndent = '\t';

// The programs of a long script are the first words of its commands: after these words a command goes on…
const LeadingShellWords: ReadonlySet<string> = new Set([
	'!', '{', '}', 'do', 'elif', 'else', 'exec', 'if', 'then', 'time', 'until', 'while',
]);
// …and a command that starts with a builtin or a keyword runs no program.
const ShellBuiltins: ReadonlySet<string> = new Set([
	'.', ':', '[', '[[', 'break', 'case', 'cd', 'command', 'continue', 'declare', 'done', 'echo', 'esac', 'eval', 'exit',
	'export', 'false', 'fi', 'for', 'local', 'printf', 'read', 'return', 'select', 'set', 'shift', 'source', 'test',
	'trap', 'true', 'type', 'unset', 'wait',
]);
const SingleQuotedPattern = /'[^']*'/g;
const CommandSeparatorPattern = /\n|;|&&|\|\||\||\$\(|\(|\)|`/;
const AssignmentPattern = /^\w+=/;
const ProgramPattern = /^[a-z][\w.+-]*$/;

//// Sources

const isDefineCommandCall = (node: ts.Node | undefined): node is ts.CallExpression =>
	node !== undefined
	&& ts.isCallExpression(node)
	&& ts.isIdentifier(node.expression)
	&& node.expression.text === 'defineCommand';

const callSignature = (checker: ts.TypeChecker, type: ts.Type, property: string, location: ts.Node): ts.Signature | undefined => {
	const propertySymbol = type.getProperty(property);

	if (!propertySymbol) {
		return undefined;
	}

	return checker.getTypeOfSymbolAtLocation(propertySymbol, location).getCallSignatures()[0];
};

const singleLine = (text: string): string =>
	normalizeNewlines(text)
		.replaceAll(/\s*\n\s*/g, ' ')
		.replaceAll(/;\s*}/g, ' }')
		.replaceAll(/\{\s*/g, '{ ')
		.replaceAll('readonly ', '');

interface ErrorEntry {
	readonly source: ShellErrorSource;
	readonly member: ts.PropertySignature;
}

// `OutputFormatDetails<{ … }>` is `{ … }` with the place of the parser, which the intro describes once.
const ownDetails = (typeNode: ts.TypeNode): string | undefined => {
	const text = singleLine(nodeText(typeNode));
	const output = OutputDetailsPattern.exec(text);

	if (output) {
		return output[1];
	}

	return text;
};

const readErrors = (entryExports: readonly ts.Symbol[]): ErrorEntry[] => {
	const declaration = entryExports.find((symbol) => symbol.getName() === ErrorDetailsTypeName)?.getDeclarations()?.[0];

	if (!declaration || !ts.isTypeAliasDeclaration(declaration) || !ts.isTypeLiteralNode(declaration.type)) {
		throw new Error(`${ErrorDetailsTypeName} is not a type literal exported from the entry`);
	}

	return declaration.type.members.flatMap((member) => {
		if (!ts.isPropertySignature(member) || member.type === undefined || !ts.isStringLiteral(member.name)) {
			return [];
		}

		return [{ member, source: { code: member.name.text, details: ownDetails(member.type) } }];
	});
};

// The name the command itself gives the args: `path` of `build: (path: string) => …`; none for a destructured one.
const buildParameterName = (definition: ts.ObjectLiteralExpression): string | undefined => {
	const build = definition.properties.find((property) => property.name !== undefined && property.name.getText() === 'build');
	const implementation = build !== undefined && ts.isPropertyAssignment(build) ? build.initializer : build;
	const parameter = implementation !== undefined && ts.isFunctionLike(implementation) ? implementation.parameters[0] : undefined;

	return parameter !== undefined && ts.isIdentifier(parameter.name) ? parameter.name.text : undefined;
};

interface CommandDeclaration {
	readonly exportName: string;
	readonly declaration: ts.VariableDeclaration & { readonly initializer: ts.CallExpression };
}

class CommandReader {
	private readonly checker: ts.TypeChecker;
	private readonly packageRoot: string;
	private readonly commandsDirectory: string;
	private readonly errors: readonly ErrorEntry[];
	private readonly thrown: ThrownCodeCollector;
	// the types shown so far in each folder
	private readonly shownTypes = new Map<string, Set<string>>();

	public constructor(program: ts.Program, packageRoot: string, errors: readonly ErrorEntry[]) {
		this.checker = program.getTypeChecker();
		this.packageRoot = toPosixPath(packageRoot);
		this.commandsDirectory = toPosixPath(path.join(packageRoot, 'src', 'commands'));
		this.errors = errors;
		this.thrown = new ThrownCodeCollector(
			program,
			path.join(packageRoot, 'src'),
			errors.map(({ source }) => source.code),
			{ skippedDirectories: [path.join(packageRoot, CommonErrorDirectory)] },
		);
	}

	// In the order of the reference: a type is shown under the first command of the folder that uses it.
	public read({ exportName, declaration }: CommandDeclaration): CommandSource {
		const fileName = declaration.getSourceFile().fileName;
		const folder = path.posix.relative(this.commandsDirectory, fileName).split('/')[0];
		const definition = declaration.initializer.arguments[0];
		const hasParse = definition !== undefined
			&& ts.isObjectLiteralExpression(definition)
			&& definition.properties.some((property) => property.name !== undefined && property.name.getText() === 'parse');
		const commandType = this.checker.getTypeAtLocation(declaration);
		const shown = this.shownTypes.get(folder) ?? new Set<string>();
		const collector = new TypeDeclarationCollector(
			this.checker,
			path.posix.dirname(this.commandsDirectory),
			new Set([...CommonTypes, ...shown]),
		);
		const buildParameter = callSignature(this.checker, commandType, 'build', declaration)?.getParameters()[0];
		const argsType = buildParameter ? this.checker.getTypeOfSymbolAtLocation(buildParameter, declaration) : undefined;
		const parseSignature = callSignature(this.checker, commandType, 'parse', declaration);
		const resultType = parseSignature ? this.checker.getReturnTypeOfSignature(parseSignature) : undefined;
		const hasArgs = argsType !== undefined && (argsType.flags & ts.TypeFlags.Void) === 0;
		const argsName = definition !== undefined && ts.isObjectLiteralExpression(definition) ? buildParameterName(definition) : undefined;

		if (hasArgs) {
			collector.fromType(argsType);
		}

		if (resultType && hasParse) {
			collector.fromType(resultType);
		}

		collector.declarations.forEach(({ name }) => shown.add(name));
		this.shownTypes.set(folder, shown);

		const thrownCodes = new Set(this.thrown.codesOf([declaration.initializer]));

		return {
			exportName,
			folder,
			sourcePath: path.posix.relative(this.packageRoot, fileName),
			doc: readDocComment(declaration),
			argsName: argsName ?? DefaultArgsName,
			argsType: hasArgs ? this.checker.typeToString(argsType, undefined, TypeFormat) : undefined,
			resultType: resultType && hasParse ? this.checker.typeToString(resultType, undefined, TypeFormat) : 'CommandOutput',
			hasParse,
			typeDeclarations: collector.declarations,
			typeLinks: [...collector.skipped].filter((name) => !CommonTypes.has(name)),
			errors: this.errors.filter(({ source }) => thrownCodes.has(source.code)).map(({ source }) => source),
		};
	}
}

/** Every `defineCommand` export reachable from the entry of the package, in the order of their names. */
export const readCommandSources = (packageRoot: string): CommandSources => {
	const entry = 'src/index.ts';
	const program = createPackageProgram(packageRoot, entry);
	const entryExports = readEntryExports(program, path.join(packageRoot, entry));
	const errors = readErrors(entryExports);
	const reader = new CommandReader(program, packageRoot, errors);
	const commands = entryExports
		.flatMap((symbol): CommandDeclaration[] => {
			const declaration = symbol.valueDeclaration;

			return declaration && ts.isVariableDeclaration(declaration) && isDefineCommandCall(declaration.initializer)
				? [{ exportName: symbol.getName(), declaration: declaration as CommandDeclaration['declaration'] }]
				: [];
		})
		.toSorted((left, right) => compareNames(left.exportName, right.exportName))
		.map((command) => reader.read(command));
	const thrown = new Set(commands.flatMap(({ errors: commandErrors }) => commandErrors.map(({ code }) => code)));

	return {
		commands,
		unattributedErrorCodes: errors
			.map(({ source }) => source.code)
			.filter((code) => !thrown.has(code) && !CommonErrorCodePattern.test(code)),
	};
};

//// Results

const isPrimitive = (value: unknown): boolean => value === null || typeof value !== 'object';

// A `Map` as an object, a `Set` as an array, a `Date` as its ISO string, a long string shortened.
const toPlain = (value: unknown): unknown => {
	if (value instanceof Map) {
		return Object.fromEntries([...value].map(([key, item]) => [String(key), toPlain(item)]));
	}

	if (value instanceof Set || Array.isArray(value)) {
		return [...value].map((item) => toPlain(item));
	}

	if (value instanceof Date) {
		return value.toISOString();
	}

	if (value !== null && typeof value === 'object') {
		return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, toPlain(item)]));
	}

	if (typeof value === 'string' && value.length > MaxStringLength) {
		return `${value.slice(0, MaxStringLength)}…`;
	}

	return value;
};

const primitiveJson = (value: unknown): string => JSON.stringify(value) ?? 'null';

const shownItems = (items: readonly unknown[], max: number): unknown[] => {
	const hidden = items.length - max;

	return hidden > 0 ? [...items.slice(0, max), `… ${hidden} more`] : [...items];
};

const formatJson = (value: unknown, indent: string): string => {
	const inner = `${indent}${JsonIndent}`;

	if (Array.isArray(value) && value.every((item) => isPrimitive(item))) {
		return `[${shownItems(value, MaxPrimitiveItems).map((item) => primitiveJson(item)).join(', ')}]`;
	}

	if (Array.isArray(value)) {
		const lines = shownItems(value, MaxObjectItems).map((item) => `${inner}${formatJson(item, inner)}`);

		return `[\n${lines.join(',\n')}\n${indent}]`;
	}

	if (value !== null && typeof value === 'object') {
		const entries = Object.entries(value).filter(([, item]) => item !== undefined);

		if (entries.length === 0) {
			return '{}';
		}

		const lines = entries.map(([key, item]) => `${inner}${JSON.stringify(key)}: ${formatJson(item, inner)}`);

		return `{\n${lines.join(',\n')}\n${indent}}`;
	}

	return value === undefined ? 'undefined' : primitiveJson(value);
};

// Compact JSON: an array of primitives on one line, of objects only the first items.
const formatResult = (value: unknown): string => truncateText(formatJson(toPlain(value), ''), MaxResultLines, MaxLineWidth);

// The args of an example as TypeScript: single-quoted strings, the rest as JSON.
const formatArgs = (value: unknown): string => {
	if (typeof value === 'string') {
		return `'${value.replaceAll('\\', '\\\\').replaceAll('\'', String.raw`\'`)}'`;
	}

	if (Array.isArray(value)) {
		return `[${value.map((item) => formatArgs(item)).join(', ')}]`;
	}

	if (value !== null && typeof value === 'object') {
		return `{ ${Object.entries(value).map(([key, item]) => `${key}: ${formatArgs(item)}`).join(', ')} }`;
	}

	return primitiveJson(value);
};

//// Rendering

const renderUsage = (source: CommandSource, facts: CommandFacts): string => {
	const example = typeof facts.example === 'string' ? undefined : facts.example;
	const exampleArgs = example?.args;
	const argument = exampleArgs === undefined ? source.argsName : formatArgs(exampleArgs);
	const call = source.argsType === undefined
		? `invoke(ctx, ${source.exportName})`
		: `invoke(ctx, ${source.exportName}, ${argument})`;
	const result = facts.readOnly ? source.resultType : `InvokeOutcome<${source.resultType}>`;
	const argsNote = source.argsType === undefined || exampleArgs !== undefined ? '' : `${source.argsName}: ${source.argsType} `;
	const variable = facts.readOnly ? 'result' : 'outcome';
	const usage = `const ${variable} = await ${call}; // ${argsNote}→ ${result}`;
	const types = source.typeDeclarations.map(({ text }) => text.replaceAll(/^export /gm, ''));

	return codeBlock([usage, ...types].join('\n\n'), 'ts');
};

// Single-quoted text is data (an awk program, a format), double quotes only group words.
const programsOf = (script: string): string[] => {
	const programs = script
		.replaceAll(SingleQuotedPattern, ' ')
		.replaceAll('"', ' ')
		.split(CommandSeparatorPattern)
		.map((part) =>
			part
				.trim()
				.split(/\s+/)
				.filter((word) => !AssignmentPattern.test(word))
				.find((word) => !LeadingShellWords.has(word)))
		.filter((word): word is string => word !== undefined && !ShellBuiltins.has(word) && ProgramPattern.test(word));

	return [...new Set(programs)];
};

const isShortScript = (script: string): boolean => {
	const lines = script.split('\n');

	return lines.length <= MaxScriptLines && lines.every((line) => line.length <= MaxScriptWidth);
};

const renderErrors = (source: CommandSource, facts: CommandFacts): string => {
	const isDefaultExit = facts.exitCodes.length === 1 && facts.exitCodes[0] === 0;
	const exit = isDefaultExit ? 'exit code ≠ 0' : `exit code not in ${facts.exitCodes.join(', ')}`;
	const codes = source.errors.map(({ code, details }) =>
		(details === undefined ? inlineCode(code) : `${inlineCode(code)} ${inlineCode(details)}`));

	return `errors: ${[exit, ...codes].join(', ')}`;
};

// One line: the script when it is short, otherwise its programs and a link to the source; the mode and the errors.
const renderRuns = (source: CommandSource, facts: CommandFacts): string[] => {
	const script = typeof facts.example === 'string' ? undefined : normalizeNewlines(facts.example.commandLine).trim();
	const notes = [
		facts.readOnly ? 'read-only' : 'changes the host',
		...facts.programs.length > 0 ? [`needs ${facts.programs.map((program) => inlineCode(program)).join(', ')}`] : [],
		...facts.secretStdout ? ['stdout is secret: only in the result'] : [],
		renderErrors(source, facts),
	].join(' · ');

	if (script !== undefined && isShortScript(script) && !script.includes('\n')) {
		return [`Runs ${inlineCode(script)} · ${notes}`];
	}

	if (script !== undefined && isShortScript(script)) {
		return [codeBlock(script, 'sh'), '', notes];
	}

	const programs = script === undefined ? [] : programsOf(script);
	const shownPrograms = programs.length > 0 ? programs : [facts.name];

	return [`Runs ${shownPrograms.map((program) => inlineCode(program)).join(', ')} ([script](${source.sourcePath})) · ${notes}`];
};

const renderExample = (source: CommandSource, example: CommandExample | string): string[] => {
	if (typeof example === 'string') {
		return source.hasParse ? ['', `No example: ${example}`] : [];
	}

	if (!source.hasParse) {
		return [];
	}

	const notes = [
		...example.exitCode === 0 ? [] : [`exit ${example.exitCode}`],
		...example.stream === 'stdout' ? [] : [example.stream === 'both' ? 'stdout and stderr' : 'stderr'],
	];
	const note = notes.length > 0 ? ` (${notes.join(', ')})` : '';

	return ['', `Result on ${inlineCode(example.fixture)}${note}:`, '', codeBlock(formatResult(example.result), 'json')];
};

const ReferenceIntro = [
	'# `taskop-shell` commands',
	'',
	'Generated from the code by `src/reference/reference.test.ts`; do not edit it by hand. Describe a command in its JSDoc,',
	'then run `vitest -u` in the package: the test fails while this file differs from the code.',
	'',
	'A task runs a command with `invoke` of `taskop-core`: `const space = await invoke(ctx, df, \'/\');`. A read-only',
	'command gives its result and also runs in `--check` and preflight. A command that changes the host needs a',
	'`ChangeContext` and gives an `InvokeOutcome` (`{ executed: true, result }`, or `executed: false` when `--check` or',
	'`creates` skipped it); in preflight it is an error (`PreflightMutationError`). A command without `parse` gives the',
	'`CommandOutput` itself (`stdout`, `stderr`, `exitCode`).',
	'',
	'Under every command: the call with its types, what runs on the host and how it fails, then what `parse` gives on a',
	'real output of a fixture (`fixtures/<name>.txt`), shortened. Programs a command needs beyond the base system',
	'(`needs …`) are checked before its first run: `MissingProgramsError`. An exit code the command does not take as an',
	'answer is a `CommandFailedError`; an output `parse` cannot read is an `OutputFormatError` with a `shell.output.*`',
	'code, its details also name the command and the host. Every command with args may throw `shell.value.nul` or',
	'`shell.value.type` for an argument that can\'t go into a script (a NUL, a value that is not text or a number);',
	'`shell.interpolation.*` is a value put where a script template can\'t refer to it as one exact word: inside',
	'single quotes, a comment, a quoted heredoc, backticks, arithmetic or `${…}`, or glued to `\\`, `$` or `~`.',
].join('\n');

const renderCommand = (source: CommandSource, facts: CommandFacts, typeLink: (name: string) => string): string => {
	const links = source.typeLinks.length > 0 ? ['', `Types above: ${source.typeLinks.map((name) => typeLink(name)).join(', ')}.`] : [];

	return [
		`### ${inlineCode(source.exportName)}`,
		'',
		source.doc?.text ?? '',
		'',
		renderUsage(source, facts),
		...links,
		'',
		...renderRuns(source, facts),
		...renderExample(source, facts.example),
	].join('\n');
};

/** The whole `REFERENCE.md`: the commands grouped by their folder, with a table of contents. */
export const renderCommandReference = (sources: readonly CommandSource[], factsOf: (exportName: string) => CommandFacts): string => {
	const slugger = new HeadingSlugger();

	slugger.slug('Contents');

	const folders = [...new Set(sources.map(({ folder }) => folder))].toSorted(compareNames);
	const contents: string[] = [];
	const sections = folders.map((folder) => {
		const commands = sources.filter((source) => source.folder === folder);
		// in the order of the headings: GitHub numbers a repeated anchor by its position in the document
		const folderSlug = slugger.slug(folder);
		const typeOwners = new Map<string, { exportName: string; slug: string }>();
		const typeLink = (name: string): string => {
			const owner = typeOwners.get(name);

			return owner === undefined ? inlineCode(name) : `[${inlineCode(name)}](#${owner.slug})`;
		};
		const rendered = commands.map((source) => {
			const slug = slugger.slug(source.exportName);

			source.typeDeclarations.forEach(({ name }) => typeOwners.set(name, { exportName: source.exportName, slug }));

			return { slug, text: renderCommand(source, factsOf(source.exportName), typeLink) };
		});
		const links = commands.map(({ exportName }, index) => `[${inlineCode(exportName)}](#${rendered[index].slug})`);

		contents.push(`- [${folder}](#${folderSlug}): ${links.join(', ')}`);

		return [`## ${folder}`, '', ...rendered.flatMap(({ text }) => [text, ''])].join('\n').trimEnd();
	});

	return `${[ReferenceIntro, '## Contents', contents.join('\n'), ...sections].join('\n\n').trimEnd()}\n`;
};

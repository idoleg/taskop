import { readFileSync } from 'node:fs';

import type { Command } from './commands/index.ts';

export interface Fixture {
	// what produced the output, anonymized like the output itself
	readonly command: string;
	// `2026-10-31`
	readonly date: string;
	// `Ubuntu 26.04 (resolute), amd64`: the machine is never named, only what its output depends on
	readonly os: string;
	readonly description?: string;
	// `exit:` — the code the command ended with, `0` by default
	readonly exitCode: number;
	// `stream:` — where `output` was printed, `stdout` by default
	readonly stream: FixtureStream;
	// the output of the command byte for byte
	readonly output: string;
}

/** Where the output of a fixture was printed; `both` — stdout and stderr together, as an operation joins them. */
export type FixtureStream = 'both' | 'stderr' | 'stdout';

interface FixtureFields {
	readonly command?: string;
	readonly date?: string;
	readonly os?: string;
	readonly description?: string;
	readonly exit?: string;
	readonly stream?: string;
}

const FixtureStreams: readonly string[] = ['both', 'stderr', 'stdout'] satisfies FixtureStream[];
const ExitCodePattern = /^\d+$/;

const FixturesDirectory = new URL('../fixtures/', import.meta.url);
const HeaderPattern = /^---\n(.*?)\n---\n/s;
const FieldPattern = /^([a-z]+):(?: (.*))?$/;
const BlockIndent = '  ';
const SpecialCharactersPattern = /[.*+?^${}()|[\]\\]/g;

//// matches

// At the start of a line: `env` puts its assignments before the command. After it a space or the end of the command.
const signaturePattern = (signature: string): RegExp =>
	new RegExp(String.raw`(?:^|\n)\s*${signature.replaceAll(SpecialCharactersPattern, String.raw`\$&`)}(?:[\s;&|)]|$)`);

/**
 * A rule for `FakeTransport.on`: matches the script of the command, so a change of its flags breaks no foreign test.
 * With `args` — only that exact call, without — any call of the command.
 */
export const matches = <Args>(command: Command<Args, unknown>, ...[args]: [args?: Args]): ((script: string) => boolean) => {
	if (args !== undefined) {
		const { text } = command.build(args);

		return (script) => script.includes(text);
	}

	const pattern = signaturePattern(command.signature);

	return (script) => pattern.test(script);
};

//// Fixtures

// A value in quotes, as YAML has it: `'…'` with `''` for a quote inside, or `"…"`.
const unquote = (value: string): string => {
	if (value.length >= 2 && value.startsWith(`'`) && value.endsWith(`'`)) {
		return value.slice(1, -1).replaceAll(`''`, `'`);
	}

	if (value.length >= 2 && value.startsWith('"') && value.endsWith('"')) {
		return value.slice(1, -1);
	}

	return value;
};

// `key: value`, or `key: |` and the lines of the value indented below it, which are kept as written.
const parseHeader = (header: string): Map<string, string> => {
	const fields = new Map<string, string>();
	let block: string | undefined;

	header.split('\n').forEach((line) => {
		const field = FieldPattern.exec(line);

		if (field) {
			const [, key, value = ''] = field;

			block = value === '|' ? key : undefined;
			fields.set(key, value === '|' ? '' : unquote(value));
		} else if (block !== undefined) {
			const text = line.startsWith(BlockIndent) ? line.slice(BlockIndent.length) : line;
			const previous = fields.get(block);

			fields.set(block, previous === '' ? text : `${previous}\n${text}`);
		} else {
			throw new TypeError(`not a header field: ${line}`);
		}
	});

	return fields;
};

/** Splits the text of a fixture into its header and the output, which stays byte for byte. */
export const parseFixture = (text: string): Fixture => {
	const header = HeaderPattern.exec(text);

	if (!header) {
		throw new TypeError('no header: a fixture starts with a block between `---` lines');
	}

	const fields: FixtureFields = Object.fromEntries(parseHeader(header[1]));
	const {
		command,
		date,
		os,
		description,
		exit = '0',
		stream = 'stdout',
	} = fields;

	if (command === undefined || date === undefined || os === undefined) {
		throw new TypeError('the header needs `command`, `date` and `os`');
	}

	if (!ExitCodePattern.test(exit)) {
		throw new TypeError(`\`exit\` is a number, not ${exit}`);
	}

	if (!FixtureStreams.includes(stream)) {
		throw new TypeError(`\`stream\` is one of ${FixtureStreams.join(', ')}, not ${stream}`);
	}

	return {
		command,
		date,
		os,
		description,
		exitCode: Number(exit),
		stream: stream as FixtureStream,
		output: text.slice(header[0].length),
	};
};

/** Reads `fixtures/<name>.txt` with its header: which command gave the output, when and on what OS. */
export const readFixture = (name: string): Fixture => {
	try {
		return parseFixture(readFileSync(new URL(`${name}.txt`, FixturesDirectory), 'utf8'));
	} catch (error) {
		throw error instanceof TypeError ? new TypeError(`fixture ${name}: ${error.message}`) : error;
	}
};

/** Returns the command output saved in a fixture: `fixture('systemctl/show/masked')`. */
export const fixture = (name: string): string => readFixture(name).output;

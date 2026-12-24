import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import * as commands from '../commands/catalog.ts';
import type { Command, CommandOutput } from '../commands/index.ts';
import { readFixture } from '../testing.ts';
import type { FixtureStream } from '../testing.ts';

import { readCommandSources, renderCommandReference } from './command-reference.test-utils.ts';
import type { CommandExample, CommandFacts, CommandSource } from './command-reference.test-utils.ts';
import { compareNames, findUnpublishableText } from './markdown.test-utils.ts';
import { normalizeNewlines } from './typescript.test-utils.ts';

type CatalogName = keyof typeof commands;

interface ReferenceExample {
	readonly fixture?: string;
	// given — `parse` gets them, and `build(args)` must give the command of the fixture's header
	readonly args?: unknown;
}

const packageRoot = fileURLToPath(new URL('../..', import.meta.url));
const FixturesDirectory = new URL('../../fixtures/', import.meta.url);
const SharedHelpers = ['typescript.test-utils.ts', 'markdown.test-utils.ts'];
const CopyNotePattern = /A copy of this file lives in/;

// By default the first fixture of the command by name; these pick a more telling one, or args `parse` needs.
const ReferenceExamples: Partial<Record<CatalogName, ReferenceExample>> = {
	curlHttpStatus: { fixture: 'curl/http-status.ok' },
	dockerComposeConfigHashes: { fixture: 'docker-compose/config-hashes.two-services' },
	dockerComposeContainers: { fixture: 'docker-compose/containers.two-services' },
	dockerComposeDryRun: { fixture: 'docker-compose/dry-run.recreate' },
	dockerImageIds: { fixture: 'docker/image-ids.present-and-missing' },
	fileHashes: { fixture: 'file/hashes.some-missing' },
	hostnamectlSetHostname: { fixture: 'hostnamectl/set-hostname.same-name' },
	missingPrograms: { fixture: 'missing-programs/some-missing' },
	needrestartKernel: { fixture: 'needrestart/kernel.version-upgrade' },
	opensslCertificate: { fixture: 'openssl/certificate.valid' },
	opWhoami: { fixture: 'op/whoami.signed-in' },
	rebootMarked: { fixture: 'reboot/marked.with-reason' },
	rebootRequiredFile: { fixture: 'reboot/required-file/required' },
	systemctlFailed: { fixture: 'systemctl/failed.one-failed' },
	systemctlShow: { fixture: 'systemctl/show/units-mixed', args: ['ssh', 'cron', 'no-such-unit'] },
	ufwStatus: { fixture: 'ufw/status/active-with-v6' },
};

const NoExample: Partial<Record<CatalogName, string>> = {
	tarArchive: 'the output is a binary archive.',
};

const allFixtures = readdirSync(fileURLToPath(FixturesDirectory), { recursive: true, encoding: 'utf8' })
	.filter((file) => file.endsWith('.txt'))
	.map((file) => file.replaceAll('\\', '/').replace(/\.txt$/, ''))
	.toSorted(compareNames);

const fixturePrefix = (name: string): string => `${name.replaceAll(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)}-`;

const catalogPrefixes = Object.keys(commands).map((name) => fixturePrefix(name));

// The rule of `fixtures.test.ts` (`systemctlShow` is `systemctl/show.<case>` or `systemctl/show/<case>`), but a fixture
// of `dockerLoginCheck` is not one of `dockerLogin`: it goes to the command with the longest matching prefix.
const fixturesOf = (name: string): string[] => {
	const prefix = fixturePrefix(name);

	return allFixtures.filter((fixture) => {
		const flat = fixture.replaceAll(/[/.]/g, '-');

		return flat.startsWith(prefix) && !catalogPrefixes.some((other) => other.length > prefix.length && flat.startsWith(other));
	});
};

const isCatalogName = (name: string): name is CatalogName => Object.hasOwn(commands, name);

const sameCommand = (text: string): string => normalizeNewlines(text).replaceAll(/\s+/g, ' ').trim();

// `both` is stdout and stderr together: the only parser of such a fixture joins the two streams itself.
const commandOutputOf = (output: string, stream: FixtureStream, exitCode: number): CommandOutput => {
	if (stream === 'stderr') {
		return { stdout: '', stderr: output, exitCode };
	}

	return { stdout: output, stderr: '', exitCode };
};

const runFixture = (command: Command<unknown, unknown>, source: CommandSource, fixture: string, args: unknown): CommandExample => {
	const { command: headerCommand, output, exitCode, stream } = readFixture(fixture);
	const canBuild = args !== undefined || source.argsType === undefined;
	const commandLine = canBuild ? command.build(args).text : headerCommand;

	if (canBuild && sameCommand(commandLine) !== sameCommand(headerCommand)) {
		throw new Error([
			'`build(args)` differs from the command in the header of the fixture:',
			`  build:  ${sameCommand(commandLine)}`,
			`  header: ${sameCommand(headerCommand)}`,
		].join('\n'));
	}

	return {
		fixture,
		commandLine,
		stream,
		exitCode,
		args,
		result: source.hasParse ? command.parse(commandOutputOf(output, stream, exitCode), args) : undefined,
	};
};

const runExample = (name: CatalogName, source: CommandSource): CommandExample | string => {
	const noExample = NoExample[name];

	if (noExample !== undefined) {
		return noExample;
	}

	const { fixture = fixturesOf(name)[0], args } = ReferenceExamples[name] ?? {};

	if (fixture === undefined) {
		return 'the command has no fixture.';
	}

	// the catalog is a union of commands with different arguments: an example passes its own
	const command = commands[name] as unknown as Command<unknown, unknown>;

	try {
		return runFixture(command, source, fixture, args);
	} catch (error) {
		const reason = error instanceof Error ? error.message : String(error);

		throw new Error(`the example of ${name} on fixture ${fixture} fails, set its fixture or args in ReferenceExamples: ${reason}`, {
			cause: error,
		});
	}
};

const { commands: sources, unattributedErrorCodes } = readCommandSources(packageRoot);

const factsOf = (exportName: string): CommandFacts => {
	const source = sources.find((item) => item.exportName === exportName);

	if (!isCatalogName(exportName) || source === undefined) {
		throw new Error(`${exportName} is not in the catalog`);
	}

	const { name, readOnly, programs, exitCodes, secretStdout } = commands[exportName];

	return { name, readOnly, programs, exitCodes, secretStdout, example: runExample(exportName, source) };
};

let reference: string | undefined;

// Built on demand: a failing example fails the tests that show the text, not the check of JSDoc.
const renderReference = (): string => {
	if (reference === undefined) {
		reference = renderCommandReference(sources, factsOf);
	}

	return reference;
};

const withoutCopyNote = (text: string): string =>
	normalizeNewlines(text)
		.split('\n')
		.filter((line) => !CopyNotePattern.test(line))
		.join('\n');

describe('REFERENCE.md', () => {
	it('every command has JSDoc', () => {
		const undocumented = sources.filter(({ doc }) => doc === undefined || doc.text === '').map(({ exportName }) => exportName);

		expect(undocumented, `commands without JSDoc right before \`defineCommand\`: ${undocumented.join(', ')}`).toEqual([]);
	});

	it('every command of the entry is in the catalog', () => {
		expect(sources.map(({ exportName }) => exportName)).toEqual(Object.keys(commands).toSorted(compareNames));
	});

	it('every code of `ShellErrorDetails` is thrown by a command, or is common to all of them', () => {
		expect(unattributedErrorCodes).toEqual([]);
	});

	it('holds no section signs or Cyrillic text', () => {
		expect(findUnpublishableText(renderReference())).toEqual([]);
	});

	it('is up to date: `vitest -u` rewrites it', async () => {
		await expect(renderReference()).toMatchFileSnapshot('../../REFERENCE.md');
	});
});

describe('the helpers shared with taskop-operations', () => {
	it.each(SharedHelpers)('%s is the same in both packages', (file) => {
		const own = readFileSync(new URL(file, import.meta.url), 'utf8');
		const copy = readFileSync(new URL(`../../../taskop-operations/src/reference/${file}`, import.meta.url), 'utf8');

		expect(withoutCopyNote(copy), `change src/reference/${file} in both packages`).toBe(withoutCopyNote(own));
	});
});

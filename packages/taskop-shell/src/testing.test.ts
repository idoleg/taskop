import { describe, expect, it } from 'vitest';

import { defineCommand, missingPrograms } from './commands/index.ts';
import { rawShell } from './shell/index.ts';
import { fixture, matches, parseFixture, readFixture } from './testing.ts';

const systemctlShow = defineCommand({
	name: 'systemctl show',
	readOnly: true,
	build: (units: readonly string[]) => rawShell`systemctl show -- ${units}`,
});

describe('matches', () => {
	it('without arguments takes any call of the command', () => {
		const rule = matches(systemctlShow);

		expect(rule(systemctlShow.build(['docker']).text)).toBe(true);
		expect(rule(systemctlShow.build(['ssh', 'cron']).text)).toBe(true);
	});

	it('does not take a similar command', () => {
		const rule = matches(systemctlShow);

		expect(rule('systemctl show-environment')).toBe(false);
		expect(rule('systemctl status docker')).toBe(false);
		expect(rule('echo systemctl show')).toBe(false);
	});

	it.each([';', ' ;', '&&', '|', ')'])('takes the command before %j', (separator) => {
		expect(matches(systemctlShow)(`systemctl show${separator} true`)).toBe(true);
	});

	it('finds the command after the assignments of `env`', () => {
		expect(matches(systemctlShow)(`TOKEN='value'\nexport TOKEN\n${systemctlShow.build(['docker']).text}`)).toBe(true);
	});

	it('with arguments takes only that call', () => {
		const rule = matches(systemctlShow, ['docker']);

		expect(rule(systemctlShow.build(['docker']).text)).toBe(true);
		expect(rule(systemctlShow.build(['ssh']).text)).toBe(false);
	});

	it('takes the signature of a command that does not start with its name', () => {
		expect(matches(missingPrograms)(missingPrograms.build(['curl']).text)).toBe(true);
	});
});

describe('parseFixture', () => {
	it('splits the header and the output', () => {
		const header = 'command: df /\ndate: 2026-10-31\nos: Debian 13 (trixie), arm64\ndescription: The root';

		expect(parseFixture(`---\n${header}\n---\nline 1\nline 2\n`)).toEqual({
			command: 'df /',
			date: '2026-10-31',
			os: 'Debian 13 (trixie), arm64',
			description: 'The root',
			exitCode: 0,
			stream: 'stdout',
			output: 'line 1\nline 2\n',
		});
	});

	it('takes a command of several lines', () => {
		const { command } = parseFixture('---\ncommand: |\n  first\n\n    second\ndate: 2026-10-31\nos: Debian 13\n---\n');

		expect(command).toBe('first\n\n  second');
	});

	it('keeps the output as it is, a line `---` included', () => {
		expect(parseFixture('---\ncommand: a\ndate: b\nos: c\n---\n---\n  text  \n\n').output).toBe('---\n  text  \n\n');
	});

	it('an empty output is an output', () => {
		expect(parseFixture('---\ncommand: a\ndate: b\nos: c\n---\n').output).toBe('');
	});

	it('a description is optional', () => {
		expect(parseFixture('---\ncommand: a\ndate: b\nos: c\n---\n').description).toBeUndefined();
	});

	it('exit code 0 and stdout by default, `exit` and `stream` otherwise', () => {
		expect(parseFixture('---\ncommand: a\ndate: b\nos: c\n---\n')).toMatchObject({ exitCode: 0, stream: 'stdout' });
		expect(parseFixture('---\ncommand: a\ndate: b\nos: c\nexit: 7\nstream: both\n---\n'))
			.toMatchObject({ exitCode: 7, stream: 'both' });
		expect(() => parseFixture('---\ncommand: a\ndate: b\nos: c\nexit: one\n---\n')).toThrow('`exit` is a number');
		expect(() => parseFixture('---\ncommand: a\ndate: b\nos: c\nstream: stdin\n---\n')).toThrow('`stream` is one of');
	});

	it('takes a one-line value out of its YAML quotes, a block stays as written', () => {
		expect(parseFixture(`---\ncommand: 'cat -- ''a b'''\ndate: b\nos: c\n---\n`).command).toBe(`cat -- 'a b'`);
		expect(parseFixture('---\ncommand: "echo"\ndate: b\nos: c\n---\n').command).toBe('echo');
		expect(parseFixture(`---\ncommand: |\n  'a'\ndate: b\nos: c\n---\n`).command).toBe(`'a'`);
	});

	it('takes neither a fixture without a header nor one without the required fields', () => {
		expect(() => parseFixture('line 1\n')).toThrow('no header');
		expect(() => parseFixture('---\ncommand: a\ndate: b\n---\n')).toThrow('the header needs');
		expect(() => parseFixture('---\ncommand: a\nnot a field\n---\n')).toThrow('not a header field');
	});
});

describe('fixture', () => {
	it('gives the output without the header', () => {
		expect(fixture('missing-programs/some-missing')).toBe('no-such-program-taskop\n');
	});

	it('readFixture gives the header too', () => {
		expect(readFixture('df/vm-disk')).toMatchObject({ command: 'df -B1 --output=size,used,avail -- /', date: '2026-10-31' });
	});

	it('names what is missing', () => {
		expect(() => fixture('no-such/fixture')).toThrow('no-such/fixture.txt');
	});
});

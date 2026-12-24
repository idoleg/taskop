import { describe, expect, it } from 'vitest';

import { RawShell } from './raw-shell.ts';
import type { NotAnArgument } from './raw-shell.types.ts';
import { ShellArgumentError } from './shell-argument-error.ts';
import { joinCommands, raw, rawShell } from './shell-template.ts';
import { UnsafeInterpolationError } from './unsafe-interpolation-error.ts';

describe('rawShell', () => {
	it('expands an array into several quoted arguments', () => {
		expect(rawShell`docker compose up -d ${['app-api', 'web api']}`.text).toBe(`docker compose up -d app-api 'web api'`);
	});

	it('expands an empty array into nothing', () => {
		expect(rawShell`docker compose restart ${[]}`.text).toBe('docker compose restart ');
	});

	it('puts numbers in as they are', () => {
		expect(rawShell`ufw allow ${2222}/tcp`.text).toBe('ufw allow 2222/tcp');
	});

	it('keeps an unescaped fragment and carries the mark over', () => {
		const command = rawShell`echo ${new RawShell('$HOME', true)} ${'$HOME'}`;

		expect(command.text).toBe(`echo $HOME '$HOME'`);
		expect(command.unescaped).toBe(true);
		expect(rawShell`echo ${'$HOME'}`.unescaped).toBe(false);
	});

	it('puts a ready command in as it is', () => {
		const inner = rawShell`op read ${'op://Vault/Item/field with space'}`;

		expect(rawShell`VALUE="$(${inner})"`.text).toBe(`VALUE="$(op read 'op://Vault/Item/field with space')"`);
		expect(rawShell`VALUE="$(${inner})"`.unescaped).toBe(false);
	});

	it('carries the bypassed fragments over', () => {
		const bypassed = new RawShell('quoted', false, ['quoted']);

		expect(rawShell`first ${bypassed} ${[bypassed]}`.bypassed).toEqual(['quoted', 'quoted']);
	});

	it.each([
		['undefined', undefined],
		['null', null],
		['an object', { path: '/etc' }],
		['a boolean', true],
		['NaN', Number.NaN],
		['a nested array', [['a']]],
	])('rejects %s', (_, value) => {
		expect(() => rawShell`echo ${value as never}`).toThrow(ShellArgumentError);
		expect(() => rawShell`echo ${value as never}`).toThrow(expect.objectContaining({ code: 'shell.value.type' }));
	});

	it('names the type of a rejected value', () => {
		expect(() => rawShell`echo ${'ok'} ${[['a']] as never}`)
			.toThrow(expect.objectContaining({ details: { position: 2, type: 'nested-array' } }));
	});

	it('rejects strings with NUL: they cannot be passed as an argument', () => {
		expect(() => rawShell`echo ${'a\0b'}`).toThrow(expect.objectContaining({ code: 'shell.value.nul', details: { position: 1 } }));
	});

	it('rejects a labelled value by the type', () => {
		const labelled = 'value' as string & NotAnArgument;

		// @ts-expect-error a value with `NotAnArgument` is not an argument
		expect(rawShell`echo ${labelled}`.text).toBe('echo value');
		// @ts-expect-error neither is an array that may hold one
		expect(rawShell`echo ${[labelled, 'plain']}`.text).toBe('echo value plain');
	});
});

describe('rawShell: where a value may go', () => {
	const value = `$(touch pwned)'; touch pwned; '\nEOF\ntouch pwned`;
	const inner = rawShell`grep -c ${value} /var/log/app.log`;

	it.each([
		['double quotes', (): RawShell => rawShell`echo "file: ${value}"`, 'double-quotes'],
		['single quotes', (): RawShell => rawShell`echo 'file: ${value}'`, 'single-quotes'],
		['ANSI-C quotes', (): RawShell => rawShell`printf $'a\\'b ${value}'`, 'single-quotes'],
		['a comment', (): RawShell => rawShell`true # note ${value}`, 'comment'],
		['a comment after code on the line', (): RawShell => rawShell`ls; # ${value}`, 'comment'],
		['a heredoc body', (): RawShell => rawShell`cat <<EOF\n${value}\nEOF`, 'heredoc'],
		['a quoted heredoc body', (): RawShell => rawShell`cat <<'EOF' > /tmp/x\nline ${value}\nEOF`, 'heredoc'],
		['a <<- heredoc body', (): RawShell => rawShell`cat <<-END\n\t${value}\n\tEND`, 'heredoc'],
		['double quotes inside $(…)', (): RawShell => rawShell`x="$(echo "${value}")"`, 'double-quotes'],
		['a ready command with values inside double quotes', (): RawShell => rawShell`echo "${inner}"`, 'double-quotes'],
		['an array inside quotes', (): RawShell => rawShell`echo "${['a', value]}"`, 'double-quotes'],
		['the second value', (): RawShell => rawShell`echo ${'ok'} "${value}"`, 'double-quotes'],
	])('rejects a value in %s', (_, build, context) => {
		expect(build).toThrow(UnsafeInterpolationError);
		expect(build).toThrow(expect.objectContaining({ context }));
	});

	it('names the value by its number', () => {
		expect(() => rawShell`echo ${'ok'} "${value}"`).toThrow(expect.objectContaining({
			message: 'shell.interpolation.double-quotes',
			code: 'shell.interpolation.double-quotes',
			details: { position: 2 },
		}));
	});

	it.each([
		['after closed quotes', (): RawShell => rawShell`printf '%s\\n' ${value} "$HOME"`],
		['inside $(…) in double quotes', (): RawShell => rawShell`x="$(cat ${value})"`],
		['a ready command inside $(…) in double quotes', (): RawShell => rawShell`errors="$(${inner} || true)"`],
		['inside backticks', (): RawShell => rawShell`x=\`cat ${value}\``],
		['inside $(…) with a subshell', (): RawShell => rawShell`x=$( (cd /tmp && ls ${value}) )`],
		['after a heredoc', (): RawShell => rawShell`cat <<EOF > /tmp/x\nconstant\nEOF\nrm -f ${value}`],
		['before a heredoc on its line', (): RawShell => rawShell`tee ${value} <<'EOF'\nconstant\nEOF`],
		['a here-string', (): RawShell => rawShell`grep -q x <<< ${value}`],
		['a line after a comment', (): RawShell => rawShell`# a note\nrm -f ${value}`],
		['# inside a word', (): RawShell => rawShell`echo a#b ${value} \${#HOME}`],
		['an escaped quote in code', (): RawShell => rawShell`echo \\' ${value}`],
		['an escaped quote in double quotes', (): RawShell => rawShell`echo "a\\"b" ${value}`],
		['nested quotes inside $(…) in double quotes', (): RawShell => rawShell`x="$(echo "a" | grep ${value})"`],
	])('accepts a value %s', (_, build) => {
		expect(build).not.toThrow();
	});

	it.each([
		['a number inside quotes', (): RawShell => rawShell`echo "port ${2222}"`],
		['raw() inside quotes', (): RawShell => rawShell`echo "${raw('$HOME')}"`],
		['a ready command without values inside quotes', (): RawShell => rawShell`echo "${rawShell`date`}"`],
		['an empty array inside quotes', (): RawShell => rawShell`echo "${[]}"`],
	])('accepts %s: nothing there to break out', (_, build) => {
		expect(build).not.toThrow();
	});

	it('marks a command with quoted values, but not one with numbers and raw() only', () => {
		expect(rawShell`echo ${'a'}`.escapedValues).toBe(true);
		expect(rawShell`echo ${2222} ${raw('$HOME')}`.escapedValues).toBe(false);
		expect(rawShell`echo ${inner}`.escapedValues).toBe(true);
	});
});

describe('raw', () => {
	it('puts code in without escaping and marks the command', () => {
		const command = rawShell`echo ${raw('$HOME')} ${'$HOME'}`;

		expect(command.text).toBe(`echo $HOME '$HOME'`);
		expect(command.unescaped).toBe(true);
	});
});

describe('joinCommands', () => {
	it('joins commands with &&, keeping them as they are', () => {
		expect(joinCommands([rawShell`mkdir -p ${'a b'}`, rawShell`touch ${'a b/c'}`]).text).toBe(`mkdir -p 'a b' && touch 'a b/c'`);
	});
});

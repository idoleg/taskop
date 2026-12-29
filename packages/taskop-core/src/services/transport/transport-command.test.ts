import { execFileSync, spawnSync } from 'node:child_process';

import { rawShell } from 'taskop-shell';
import { describe, expect, it } from 'vitest';

import { createTransportCommand, toBashCommand } from './transport-command.ts';

// Login shells that may parse the ssh command on a host; the ones missing on this machine are skipped.
const LoginShells = ['sh', 'bash', 'dash', 'zsh'].filter((shell) => spawnSync('which', [shell]).status === 0);

// Runs the command the way ssh does: the login shell parses the string, then `bash -c` parses the script again.
const runAsSsh = (loginShell: string, script: string): string => (
	// stderr is captured into the thrown error instead of the console of the test run
	execFileSync(loginShell, ['-c', toBashCommand(script)], { encoding: 'utf8', stdio: 'pipe' })
);

// `printf '%s\0'` prints every argument followed by NUL, so the exact argv can be compared.
// Literals are cooked like in any JS template, so the backslash for printf is doubled.
const receivedArguments = (loginShell: string, values: readonly string[]): string[] => {
	const output = runAsSsh(loginShell, createTransportCommand(rawShell`printf '%s\\0' ${values}`).script);

	return output.split('\0').slice(0, -1);
};

const TrickyValues: readonly [string, string][] = [
	['spaces', 'with  two  spaces'],
	['single quote', `it's`],
	['several single quotes', `'''`],
	['quote escape sequence', `'\\''`],
	['double quotes', 'say "hi"'],
	['dollar', '$HOME'],
	['command substitution', '$(whoami)'],
	['backticks', '`whoami`'],
	['backslash', 'a\\b\\\\c'],
	['glob', '*'],
	['glob characters', '?[a]{b,c}'],
	['tilde', '~/file'],
	['newline', 'line 1\nline 2'],
	['CRLF', 'line 1\r\nline 2'],
	['tab', 'a\tb'],
	['unicode', 'naïve café 日本語'],
	['emoji', '🚀'],
	['empty string', ''],
	['flag with value', '--flag=value'],
	['leading dash', '-rf'],
	['shell operators', 'a; b | c && d > e'],
	['comment', '# not a comment'],
	['exclamation', 'hello!'],
	['percent', '100%'],
];

describe('remote command escaping: full round trip through a login shell and bash -c', () => {
	describe.each(LoginShells)('login shell %s', (loginShell) => {
		it.each(TrickyValues)('keeps %s as one argument', (_, value) => {
			expect(receivedArguments(loginShell, [value])).toEqual([value]);
		});

		it('keeps all tricky values as separate arguments at once', () => {
			const values = TrickyValues.map(([, value]) => value);

			expect(receivedArguments(loginShell, values)).toEqual(values);
		});
	});
});

describe('toBashCommand', () => {
	it('fails on an error in the middle of a pipeline', () => {
		expect(() => runAsSsh('sh', 'false | true')).toThrow();
	});

	it('fails on an unset variable', () => {
		expect(() => runAsSsh('sh', 'echo "$TASKOP_SURELY_UNSET_VARIABLE"')).toThrow();
	});

	it('stops after the first failed command', () => {
		expect(() => runAsSsh('sh', 'false; echo reached')).toThrow();
	});

	it('wraps the script into a single bash -c argument', () => {
		expect(toBashCommand(`echo 'hi'`)).toBe(`bash -c 'set -euo pipefail; echo '\\''hi'\\'''`);
	});

	it('runs bash through sudo -n with become', () => {
		expect(toBashCommand('id -u', true)).toBe(`sudo -n bash -c 'set -euo pipefail; id -u'`);
	});
});

describe('createTransportCommand', () => {
	it('keeps the text for people, the script to run and whether it contains raw fragments', () => {
		expect(createTransportCommand(rawShell`cat ${'/etc/ssh/sshd_config'}`)).toEqual({
			text: 'cat /etc/ssh/sshd_config',
			script: `__tq1=/etc/ssh/sshd_config\ncat \${__tq1+"$__tq1"}`,
			unescaped: false,
		});
	});
});

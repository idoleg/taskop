import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import { HostilePayloads } from './hostile-templates.test-utils.ts';
import { scriptArgument } from './script-argument.ts';
import { quoteShellArgument } from './shell-quote.ts';
import { raw, rawShell } from './shell-template.ts';
import { toScript } from './to-script.ts';

const isInstalled = (shell: string): boolean => {
	try {
		execFileSync(shell, ['-c', 'true'], { stdio: 'ignore' });

		return true;
	} catch {
		return false;
	}
};

describe('scriptArgument', () => {
	const inner = rawShell`printf '%s\\0' ${'a b'} "${`it's`}"`;

	it('shows the text of the inner command quoted as one argument', () => {
		expect(inner.text).toBe(`printf '%s\\0' 'a b' "'it'\\''s'"`);
		expect(rawShell`sh -c ${scriptArgument(inner)}`.text).toBe(`sh -c ${quoteShellArgument(inner.text)}`);
	});

	it('keeps the inner command as one script part, not spread', () => {
		expect(rawShell`sh -c ${scriptArgument(inner)}`.parts).toEqual([
			{ kind: 'code', text: 'sh -c ' },
			{ kind: 'script', shell: inner },
		]);
	});

	it('passes the script of the inner command, with its own prologue, as one value', () => {
		const script = toScript(rawShell`su deploy -c ${scriptArgument(rawShell`ls ${'/srv/my app'}`)}`);

		expect(script).toBe(`__tq1='__tq1='\\''/srv/my app'\\''\nls \${__tq1+"$__tq1"}'\nsu deploy -c \${__tq1+"$__tq1"}`);
	});

	it('is checked where it lands, like a value', () => {
		expect(() => rawShell`sh -c '${scriptArgument(inner)}'`).toThrow(expect.objectContaining({
			code: 'shell.interpolation.single-quotes',
			details: { position: 1 },
		}));
		expect(rawShell`sh -c "${scriptArgument(inner)}"`.references).toEqual(['word']);
		expect(rawShell`cat <<EOF\n${scriptArgument(inner)}\nEOF`.references).toEqual(['heredoc']);
	});

	it('carries the unescaped mark of the inner command', () => {
		expect(rawShell`sh -c ${scriptArgument(rawShell`echo ${raw('$HOME')}`)}`.unescaped).toBe(true);
		expect(rawShell`sh -c ${scriptArgument(inner)}`.unescaped).toBe(false);
	});
});

describe.each(['bash', 'dash'].filter(isInstalled))('scriptArgument: values of the inner command stay data in %s', (shell) => {
	const directory = mkdtempSync(path.join(tmpdir(), 'taskop-script-argument-'));

	afterAll(() => {
		rmSync(directory, { recursive: true, force: true });
	});

	it('passes hostile values in plain code, in double quotes and in a heredoc of the inner command', () => {
		HostilePayloads.forEach((payload) => {
			const inner = rawShell`printf '%s\\0' ${payload} "<${payload}>"; cat <<EOF | tr '\\n' '\\0'\n${payload}\nEOF`;
			const outer = rawShell`${raw(shell)} -c ${scriptArgument(inner)} && ${raw(shell)} -c "${scriptArgument(inner)}"`;
			const output = execFileSync(shell, ['-c', toScript(outer)], { cwd: directory, encoding: 'utf8' });
			const once = [payload, `<${payload}>`, ...payload.split('\n')];

			expect(output.split('\0').slice(0, -1)).toEqual([...once, ...once]);
			expect(readdirSync(directory).filter((name) => name.startsWith('pwned'))).toEqual([]);
		});
	});
});

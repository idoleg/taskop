import { execFileSync } from 'node:child_process';

import { describe, expect, it } from 'vitest';

import { RawShell } from './raw-shell.ts';
import { joinCommands, raw, rawShell } from './shell-template.ts';
import { toScript } from './to-script.ts';

const isInstalled = (shell: string): boolean => {
	try {
		execFileSync(shell, ['-c', 'true'], { stdio: 'ignore' });

		return true;
	} catch {
		return false;
	}
};

describe('toScript', () => {
	it('is the text itself without values', () => {
		const command = rawShell`systemctl restart nginx ${raw('&& echo $HOME')} ${2}`;

		expect(toScript(command)).toBe(command.text);
		expect(toScript(command)).toBe('systemctl restart nginx && echo $HOME 2');
	});

	it('moves every value into the prologue line and refers to it', () => {
		expect(toScript(rawShell`cp ${'a b'} ${'/srv/app'}`))
			.toBe(`__tq1='a b'; __tq2=/srv/app\ncp \${__tq1+"$__tq1"} \${__tq2+"$__tq2"}`);
	});

	it('numbers the values by their first appearance and keeps one variable per distinct value', () => {
		expect(toScript(rawShell`ln -s ${'b'} ${'a'} && ls ${'b'}`))
			.toBe(`__tq1=b; __tq2=a\nln -s \${__tq1+"$__tq1"} \${__tq2+"$__tq2"} && ls \${__tq1+"$__tq1"}`);
	});

	it('hoists the values of nested commands into the one prologue', () => {
		const inner = rawShell`op read ${'op://Vault/Item/field'}`;

		expect(toScript(rawShell`VALUE="$(${inner})"; echo ${'done'}`))
			.toBe(`__tq1=op://Vault/Item/field; __tq2=done\nVALUE="$(op read \${__tq1+"$__tq1"})"; echo \${__tq2+"$__tq2"}`);
	});

	it('gives joined commands one prologue', () => {
		const joined = joinCommands([rawShell`mkdir -p ${'a b'}`, rawShell`touch ${'a b/c'}`, rawShell`ls ${'a b'}`]);

		expect(toScript(joined))
			.toBe(`__tq1='a b'; __tq2='a b/c'\nmkdir -p \${__tq1+"$__tq1"} && touch \${__tq2+"$__tq2"} && ls \${__tq1+"$__tq1"}`);
	});

	it('keeps raw() code and numbers as they are', () => {
		expect(toScript(rawShell`echo ${raw('"$HOME"')} ${8080} ${'x y'}`)).toBe(`__tq1='x y'\necho "$HOME" 8080 \${__tq1+"$__tq1"}`);
	});

	it('keeps the values out of the line bash quotes for a syntax error', () => {
		const script = toScript(rawShell`echo ${`it's secret`} )`);

		expect(script).toBe(`__tq1='it'\\''s secret'\necho \${__tq1+"$__tq1"} )`);
		['bash', 'dash'].filter(isInstalled).forEach((shell) => {
			const run = (): string => execFileSync(shell, ['-c', script], { encoding: 'utf8', stdio: 'pipe' });

			expect(run).toThrow(expect.not.objectContaining({ stderr: expect.stringContaining('secret') }));
		});
	});

	it('leaves nothing of an empty array', () => {
		expect(toScript(rawShell`docker compose restart ${[]}`)).toBe('docker compose restart ');
	});

	it('quotes the empty string and single quotes in the prologue', () => {
		expect(toScript(rawShell`printf '%s\\0' ${''} ${`it's`}`))
			.toBe(`__tq1=''; __tq2='it'\\''s'\nprintf '%s\\0' \${__tq1+"$__tq1"} \${__tq2+"$__tq2"}`);
	});

	it('refers to a value in an unquoted heredoc body without quotes, which would stay in its text', () => {
		const command = rawShell`cat <<EOF\nuser: ${'deploy'} $(id -u ${'deploy'})\nEOF`;

		expect(toScript(command)).toBe(`__tq1=deploy\ncat <<EOF\nuser: \${__tq1} $(id -u \${__tq1+"$__tq1"})\nEOF`);
	});

	it('refers to a bypassed value like to any other', () => {
		const bypassed = new RawShell([{ kind: 'value', value: 'secret value', bypassed: true }], false);

		expect(toScript(rawShell`login -p ${bypassed}`)).toBe(`__tq1='secret value'\nlogin -p \${__tq1+"$__tq1"}`);
	});

	it('passes every value to bash and dash as it is', () => {
		const values = [`'`, `"`, '$(id)', '`id`', 'a\nb', '', ' ', '*', '-n', '\\', 'a b'];
		const script = toScript(rawShell`printf '%s\\0' ${values} x${values[0]}y`);

		['bash', 'dash'].filter(isInstalled).forEach((shell) => {
			expect(execFileSync(shell, ['-c', script], { encoding: 'utf8' }).split('\0').slice(0, -1)).toEqual([...values, `x'y`]);
		});
	});
});

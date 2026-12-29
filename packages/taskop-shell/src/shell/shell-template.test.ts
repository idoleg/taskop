import { execFile, execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { ArithmeticTemplates, HostilePayloads, HostileTemplates } from './hostile-templates.test-utils.ts';
import { AllShells, LegitPayloads, LegitTemplates } from './legit-templates.test-utils.ts';
import type { ShellName } from './legit-templates.test-utils.ts';
import { RawShell } from './raw-shell.ts';
import type { NotAnArgument, ShellPart } from './raw-shell.types.ts';
import { ShellArgumentError } from './shell-argument-error.ts';
import { joinCommands, raw, rawShell } from './shell-template.ts';
import { toScript } from './to-script.ts';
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
		const command = rawShell`echo ${new RawShell([{ kind: 'code', text: '$HOME' }], true)} ${'$HOME'}`;

		expect(command.text).toBe(`echo $HOME '$HOME'`);
		expect(command.unescaped).toBe(true);
		expect(rawShell`echo ${'$HOME'}`.unescaped).toBe(false);
	});

	it('puts a ready command in as it is', () => {
		const inner = rawShell`op read ${'op://Vault/Item/field with space'}`;

		expect(rawShell`VALUE="$(${inner})"`.text).toBe(`VALUE="$(op read 'op://Vault/Item/field with space')"`);
		expect(rawShell`VALUE="$(${inner})"`.unescaped).toBe(false);
	});

	it('keeps code and values apart: literals and numbers are code, strings are values', () => {
		expect(rawShell`echo ${'a b'} ${2} ${raw('x')} ${['c', 3]}`.parts).toEqual([
			{ kind: 'code', text: 'echo ' },
			{ kind: 'value', value: 'a b', bypassed: false },
			{ kind: 'code', text: ' ' },
			{ kind: 'code', text: '2' },
			{ kind: 'code', text: ' ' },
			{ kind: 'code', text: 'x' },
			{ kind: 'code', text: ' ' },
			{ kind: 'value', value: 'c', bypassed: false },
			{ kind: 'code', text: ' ' },
			{ kind: 'code', text: '3' },
		]);
	});

	it('spreads the parts of a ready command, bypassed marks too', () => {
		const bypassed = new RawShell([{ kind: 'value', value: 'quoted', bypassed: true }], false);

		expect(rawShell`first ${bypassed} ${[bypassed]}`.parts).toEqual([
			{ kind: 'code', text: 'first ' },
			{ kind: 'value', value: 'quoted', bypassed: true },
			{ kind: 'code', text: ' ' },
			{ kind: 'value', value: 'quoted', bypassed: true },
		]);
	});

	it('checks a hand-built command like a template', () => {
		const parts = [
			{ kind: 'code', text: `echo '` },
			{ kind: 'value', value: 'x', bypassed: false },
			{ kind: 'code', text: `'` },
		] as const;
		const build = (): RawShell => new RawShell(parts, false);

		expect(build).toThrow(expect.objectContaining({ code: 'shell.interpolation.single-quotes', details: { position: 1 } }));
	});

	it('rejects NUL in a hand-built value, a bypassed one too', () => {
		const parts = [{ kind: 'code', text: 'echo ' }, { kind: 'value', value: 'a\0b', bypassed: true }] as const;
		const build = (): RawShell => new RawShell(parts, false);

		expect(build).toThrow(expect.objectContaining({ code: 'shell.value.nul', details: { position: 1 } }));
	});

	it('keeps its own frozen copy of the parts it checked', () => {
		const parts: ShellPart[] = [{ kind: 'code', text: 'echo ' }, { kind: 'value', value: 'a b', bypassed: false }];
		const command = new RawShell(parts, false);

		parts.push({ kind: 'code', text: `'` });

		expect(command.parts).toHaveLength(2);
		expect(Object.isFrozen(command.parts)).toBe(true);
		expect(Object.isFrozen(command.parts[1])).toBe(true);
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
		expect(() => rawShell`echo ${Number.POSITIVE_INFINITY}`)
			.toThrow(expect.objectContaining({ details: { position: 1, type: 'non-finite-number' } }));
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
		['in single quotes', (): RawShell => rawShell`echo 'file: ${value}'`, 'single-quotes'],
		['in ANSI-C quotes', (): RawShell => rawShell`printf $'a\\'b ${value}'`, 'single-quotes'],
		['in single quotes inside $(…) in double quotes', (): RawShell => rawShell`x="$(echo '${value}')"`, 'single-quotes'],
		['in the single quotes of a nested script', (): RawShell => rawShell`sh -c 'ls /srv/${value}'`, 'single-quotes'],
		['of a ready command in single quotes', (): RawShell => rawShell`echo '${inner}'`, 'single-quotes'],
		['in a comment', (): RawShell => rawShell`true # note ${value}`, 'comment'],
		['in a comment after code on the line', (): RawShell => rawShell`ls; # ${value}`, 'comment'],
		['in an unquoted heredoc body', (): RawShell => rawShell`cat <<EOF > /tmp/x\nname: ${value}\nEOF`, 'heredoc'],
		['in a quoted heredoc body', (): RawShell => rawShell`cat <<'EOF' > /tmp/x\nline ${value}\nEOF`, 'heredoc'],
		['in a <<- heredoc body', (): RawShell => rawShell`cat <<-END\n\t${value}\n\tEND`, 'heredoc'],
		['in the second of two heredocs', (): RawShell => rawShell`cat <<'A' - <<B\nconstant\nA\n${value}\nB`, 'heredoc'],
		['in a heredoc body inside "$(…)"', (): RawShell => rawShell`x="$(cat <<EOF\nuser=${value}\nEOF\n)"`, 'heredoc'],
		['as a heredoc delimiter', (): RawShell => rawShell`cat <<${value}\nEOF`, 'heredoc'],
		['after a backslash', (): RawShell => rawShell`echo \\${value}`, 'escaped'],
		['after a backslash in double quotes', (): RawShell => rawShell`echo "a\\${value}"`, 'escaped'],
		['after a $', (): RawShell => rawShell`echo $${value}`, 'escaped'],
		['after a $ in double quotes', (): RawShell => rawShell`echo "a$${value}"`, 'escaped'],
		['of a ready command after a $', (): RawShell => rawShell`echo $${rawShell`${'HOME'}`}`, 'escaped'],
		['in $((…))', (): RawShell => rawShell`echo $(( ${value} + 1 ))`, 'arithmetic'],
		['in $((…)) in double quotes', (): RawShell => rawShell`x="$(( ${value} ))"`, 'arithmetic'],
		['in $(…) in $((…))', (): RawShell => rawShell`echo $(( $(stat -c %Y ${value}) + 1 ))`, 'arithmetic'],
	])('rejects a value %s', (_, build, context) => {
		expect(build).toThrow(UnsafeInterpolationError);
		expect(build).toThrow(expect.objectContaining({ context, code: `shell.interpolation.${context}`, details: { position: 1 } }));
	});

	it('names the value by its number', () => {
		expect(() => rawShell`echo ${'ok'} '${value}'`).toThrow(expect.objectContaining({
			message: 'shell.interpolation.single-quotes',
			code: 'shell.interpolation.single-quotes',
			details: { position: 2 },
		}));
	});

	it.each([
		['after closed quotes', (): RawShell => rawShell`printf '%s\\n' ${value} "$HOME"`],
		['inside $(…) in double quotes', (): RawShell => rawShell`x="$(cat ${value})"`],
		['a ready command inside $(…) in double quotes', (): RawShell => rawShell`errors="$(${inner} || true)"`],
		['after backticks', (): RawShell => rawShell`x=\`date +%s\`; rm -f ${value}`],
		['after backticks that hold a # and quotes', (): RawShell => rawShell`x=\`echo '#' "a"\` ${value}`],
		['in a multi-line command with line continuations', (): RawShell => rawShell`docker run -d \\\n\t--name ${value} \\\n\t${value}`],
		['after a line continuation inside $(…)', (): RawShell => rawShell`x="$( \\\n\tcat ${value})"`],
		['after a quoted heredoc line that ends with \\', (): RawShell => rawShell`cat <<'EOF'\nline \\\nEOF\nrm ${value}`],
		['after a double-quoted heredoc delimiter', (): RawShell => rawShell`cat <<"EOF"\nconstant\nEOF\nrm ${value}`],
		['before a quote inside ${…} in double quotes', (): RawShell => rawShell`echo ${value} "\${msg:-don't}"`],
		['after a shift inside $((…)) on an earlier command', (): RawShell => rawShell`echo ${value}; echo $(( 1 << 2 ))`],
		['after a case at the top level', (): RawShell => rawShell`case "$(uname -m)" in x86_64) a=amd64;; esac; curl -o ${value} "$a"`],
		['next to {{.Names}}', (): RawShell => rawShell`docker ps --format {{.Names}} --filter name=${value}`],
		['inside $(…) with a subshell', (): RawShell => rawShell`x=$( (cd /tmp && ls ${value}) )`],
		['after a heredoc', (): RawShell => rawShell`cat <<EOF > /tmp/x\nconstant\nEOF\nrm -f ${value}`],
		['before a heredoc on its line', (): RawShell => rawShell`tee ${value} <<'EOF'\nconstant\nEOF`],
		['a here-string', (): RawShell => rawShell`grep -q x <<< ${value}`],
		['a line after a comment', (): RawShell => rawShell`# a note\nrm -f ${value}`],
		['# inside a word', (): RawShell => rawShell`echo a#b ${value} \${#HOME}`],
		['an escaped quote in code', (): RawShell => rawShell`echo \\' ${value}`],
		['an escaped quote in double quotes', (): RawShell => rawShell`echo "a\\"b" ${value}`],
		['nested quotes inside $(…) in double quotes', (): RawShell => rawShell`x="$(echo "a" | grep ${value})"`],
		['after an escaped backslash', (): RawShell => rawShell`echo \\\\ ${value}`],
		['after an escaped $', (): RawShell => rawShell`echo \\$${value}`],
		['glued to text and to another value', (): RawShell => rawShell`docker run --name=${value} ${'img'}:${value}${'1.0'}`],
		['in an assignment', (): RawShell => rawShell`X=${value} env`],
		['in a case at the top level', (): RawShell => rawShell`case ${value} in a) echo ${value};; esac`],
		['in a command group', (): RawShell => rawShell`{ echo ${value}; } > /dev/null`],
		['next to {} of find', (): RawShell => rawShell`find . -name ${value} -exec rm {} +`],
		['with a space before a redirect', (): RawShell => rawShell`echo ${value} >/tmp/x 2>&1`],
		['right before a redirect', (): RawShell => rawShell`echo ${value}>/tmp/x ${'2'}>&1`],
		['before a line continuation and a redirect', (): RawShell => rawShell`echo hi ${value}\\\n>/dev/null`],
		['as a redirect target', (): RawShell => rawShell`echo a >${value} 2>${value}`],
		['after a shell variable', (): RawShell => rawShell`echo $HOME ${value} \${HOME}`],
		['in double quotes', (): RawShell => rawShell`echo "file: ${value}"`],
		['in double quotes inside $(…)', (): RawShell => rawShell`x="$(echo "${value}")"`],
		['a ready command with values inside double quotes', (): RawShell => rawShell`echo "${inner}"`],
		['an array inside double quotes', (): RawShell => rawShell`echo "${['a', value]}"`],
		['glued to text in double quotes', (): RawShell => rawShell`echo "--name=${value}:${value}"`],
		['after an escaped quote in double quotes', (): RawShell => rawShell`echo "a\\"${value}"`],
		['inside a brace word', (): RawShell => rawShell`echo {${value},b}`],
		['inside a brace word after a comma', (): RawShell => rawShell`echo a{b,${value}}`],
		['after a closed ${…}', (): RawShell => rawShell`echo "\${HOME}/${value}"`],
		['after a closed $((…))', (): RawShell => rawShell`echo $(( 1 + 2 )) "${value}"`],
		['after the pid', (): RawShell => rawShell`echo $$${value}`],
		['inside ${…}', (): RawShell => rawShell`echo "\${HOME:-${value}}"`],
		['inside backticks', (): RawShell => rawShell`x=\`cat ${value}\``],
		['after a ~', (): RawShell => rawShell`ls ~${value}`],
		['in a case inside "$(…)"', (): RawShell => rawShell`x="$(case a in a) echo ${value};; esac)"`],
		['after a quote inside ${…} in double quotes', (): RawShell => rawShell`echo "\${msg:-don't}" ${value}`],
		['after a shift inside ((…))', (): RawShell => rawShell`(( x = 1 << 2 ))\nls ${value}`],
		['after a heredoc delimiter that is not a plain word', (): RawShell => rawShell`cat <<E-F\nE-F\nls ${value}`],
		['after a line continuation glued to a word', (): RawShell => rawShell`echo a\\\n${value}`],
		[`next to $'…' in [ ]`, (): RawShell => rawShell`[ ${value} = $'\\t' ]`],
		['in a glob', (): RawShell => rawShell`ls [${value}]*`],
	])('accepts a value %s', (_, build) => {
		expect(build).not.toThrow();
	});

	it.each([
		['a number inside quotes', (): RawShell => rawShell`echo "port ${2222}"`],
		['raw() inside quotes', (): RawShell => rawShell`echo "${raw('$HOME')}"`],
		['a ready command without values inside quotes', (): RawShell => rawShell`echo "${rawShell`date`}"`],
		['an empty array inside quotes', (): RawShell => rawShell`echo "${[]}"`],
		['a number inside $((…))', (): RawShell => rawShell`echo $(( ${2} + 1 ))`],
		['a number inside ${…}', (): RawShell => rawShell`echo \${HOME:-${2}}`],
		['raw() after a $', (): RawShell => rawShell`echo $${raw('HOME')}`],
		['raw() right before >', (): RawShell => rawShell`echo ${raw('2')}>/dev/null`],
		['a number inside backticks', (): RawShell => rawShell`x=\`seq ${3}\``],
		['a number after a $', (): RawShell => rawShell`echo $${1}`],
		['a number after a ~', (): RawShell => rawShell`cd ~${1}`],
		['a number right before <', (): RawShell => rawShell`read -r line ${3}</tmp/x`],
		['a number after a case inside $(…)', (): RawShell => rawShell`x=$(case a in a) true;; esac); echo ${1}`],
	])('accepts %s: nothing there to break out', (_, build) => {
		expect(build).not.toThrow();
	});

	it('checks the values of a ready command where they land in the outer one', () => {
		expect(() => rawShell`echo '${inner}'`).toThrow(expect.objectContaining({ code: 'shell.interpolation.single-quotes' }));
		expect(() => rawShell`echo $(( ${rawShell`1 + $(cat ${value})`} ))`)
			.toThrow(expect.objectContaining({ code: 'shell.interpolation.arithmetic', details: { position: 1 } }));
		expect(() => rawShell`echo ${'ok'} $${rawShell`${'x'}`}`)
			.toThrow(expect.objectContaining({ code: 'shell.interpolation.escaped', details: { position: 2 } }));
	});
});

describe('rawShell: values reach bash as they are', () => {
	const alphabet = [...`'"\\$\`\n\t ;&|*?~{},#()<>!=-.a1`];
	// a fixed sequence instead of Math.random: a failure repeats on every run
	const charAt = (index: number, offset: number): string => alphabet[(index * 31 + offset * 17 + index * offset * 7) % alphabet.length];
	const values = Array.from({ length: 300 }, (_, index) => (
		[...alphabet.slice(0, 1 + (index % 13)).keys()].map((offset) => charAt(index, offset)).join('')
	));
	const printed = (command: RawShell): string[] => (
		execFileSync('bash', ['-c', toScript(command)], { encoding: 'utf8' }).split('\0').slice(0, -1)
	);

	it('passes each value as exactly one argument', () => {
		expect(printed(rawShell`printf '%s\\0' ${values}`)).toEqual(values);
	});

	it('keeps a value glued to text or to another value one argument', () => {
		const glued = values.map((item, index) => rawShell`--option=${item}${values[(index + 1) % values.length]}`);
		const expected = values.map((item, index) => `--option=${item}${values[(index + 1) % values.length]}`);

		expect(printed(rawShell`printf '%s\\0' ${glued}`)).toEqual(expected);
	});

	it('keeps a value in double quotes exact, glued to text there too', () => {
		const quoted = values.map((item) => rawShell`"<${item}>"`);

		expect(printed(rawShell`printf '%s\\0' ${quoted}`)).toEqual(values.map((item) => `<${item}>`));
	});

	it('keeps a value in double quotes inside "$(…)" exact', () => {
		const nested = values.map((item) => rawShell`"$(printf '%s' "${item}")"`);

		// `$(…)` drops trailing newlines of the output, whatever runs inside
		expect(printed(rawShell`printf '%s\\0' ${nested}`)).toEqual(values.map((item) => item.replace(/\n+$/, '')));
	});
});

describe('rawShell: the array form', () => {
	it('makes every string one word', () => {
		const command = rawShell(['docker', 'run', '--name', 'my app', '-e', 'A=$(id)', 'a; b', 8080]);

		expect(command.text).toBe(`docker run --name 'my app' -e 'A=$(id)' 'a; b' 8080`);
		expect(command.unescaped).toBe(false);
	});

	it('takes what ${} takes: a list is several words, a ready command goes in as it is', () => {
		const command = rawShell(['ls', ['-l', '-a'], raw('*.log')]);

		expect(command.text).toBe('ls -l -a *.log');
		expect(command.unescaped).toBe(true);
	});

	it('is a command like any other: joined, put into a template', () => {
		const archive = rawShell(['tar', '-czf', '-', '/srv/my app']);

		expect(rawShell`${archive} > ${'a b'}`.text).toBe(`tar -czf - '/srv/my app' > 'a b'`);
		expect(joinCommands([archive, rawShell(['true'])]).text).toBe(`tar -czf - '/srv/my app' && true`);
	});

	it('rejects an empty array and names a bad word by its number', () => {
		expect(() => rawShell([])).toThrow(expect.objectContaining({ code: 'shell.command.empty' }));
		expect(() => rawShell(['echo', undefined as never]))
			.toThrow(expect.objectContaining({ code: 'shell.value.type', details: { position: 2, type: 'undefined' } }));
		expect(() => rawShell(['echo', 'a\0b'])).toThrow(expect.objectContaining({ code: 'shell.value.nul', details: { position: 2 } }));
	});

	it('rejects a labelled value and a plain string by the type', () => {
		const labelled = 'value' as string & NotAnArgument;
		const words: string[] = ['echo', 'a b'];

		// @ts-expect-error a value with `NotAnArgument` is not an argument
		expect(rawShell(['echo', labelled]).text).toBe('echo value');
		// @ts-expect-error neither is a list that may hold one
		expect(rawShell(['echo', [labelled, 'plain']]).text).toBe('echo value plain');
		// @ts-expect-error a string would be code nobody quoted: a template or an array
		expect(() => rawShell('echo value')).toThrow(TypeError);
		expect(rawShell(words).text).toBe(`echo 'a b'`);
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

	it('checks the joined text: a comment at the end of one command would swallow the next one', () => {
		expect(() => joinCommands([rawShell`true # note`, rawShell`rm -f ${'a b'}`]))
			.toThrow(expect.objectContaining({ code: 'shell.interpolation.comment', details: { position: 2 } }));
	});

	it('reads broken code with many open tests in no time', () => {
		const startedAt = performance.now();

		expect(rawShell`${raw('[[ a -eq b '.repeat(2000))} ${'value'}`.parts).toHaveLength(3);
		// generous: backtracking over every `[[` took several seconds
		expect(performance.now() - startedAt).toBeLessThan(2000);
	});

	it('joins thousands of commands and renders the script in linear time', () => {
		const commands = Array.from({ length: 2000 }, (_, index) => rawShell`mkdir -p ${`/srv/app ${index}`} && chown ${'app'} ${index}`);
		const startedAt = performance.now();
		const joined = joinCommands(commands);

		expect(toScript(joined).startsWith(`__tq1='/srv/app 0'; __tq2=app; `)).toBe(true);
		// generous: quadratic work would take minutes, a loaded machine only a few seconds
		expect(performance.now() - startedAt).toBeLessThan(5000);
	});
});

//// Real shells

const isInstalled = (shell: ShellName): boolean => {
	try {
		execFileSync(shell, ['-c', 'true'], { stdio: 'ignore' });

		return true;
	} catch {
		return false;
	}
};

describe.each(AllShells.filter(isInstalled))('rawShell: hostile values stay data in %s', (shell) => {
	const directory = mkdtempSync(path.join(tmpdir(), 'taskop-shell-'));
	const sentinel = path.join(directory, 'pwned');

	afterAll(() => {
		rmSync(directory, { recursive: true, force: true });
	});

	it.each(LegitTemplates.filter(({ shells }) => shells.includes(shell)))('$name', ({ build, printed }) => {
		LegitPayloads.forEach((payload) => {
			const output = execFileSync(shell, ['-c', toScript(build(payload))], { cwd: directory, encoding: 'utf8' });

			expect({ payload, ran: existsSync(sentinel) }).toEqual({ payload, ran: false });
			expect(output.split('\0').slice(0, -1)).toEqual(printed(payload));
		});
	});
});

const acceptedScripts = (build: (value: string) => RawShell, payload: string): string[] => {
	try {
		return [toScript(build(payload))];
	} catch (error) {
		if (error instanceof UnsafeInterpolationError) {
			return [];
		}

		throw error;
	}
};

// `scripts/<case>/<n>.sh` runs in `runs/<case>`, apart from the scripts: a value like `*` may remove what is around it.
// Each one is stopped after 20 s (`timeout`, else perl's `alarm`) and leaves `done/<case>/<n>.sh`, so a hanging script
// can't silently skip the ones after it. `$2` picks the cases of one batch by their last digit.
const RunAllScript = [
	'cd "$1" || exit 1',
	'if command -v timeout >/dev/null 2>&1; then limited() { timeout 20 "$@"; }',
	`elif command -v perl >/dev/null 2>&1; then limited() { perl -e 'alarm 20; exec @ARGV or exit 127' "$@"; }`,
	'else limited() { "$@"; }; fi',
	'for script in scripts/case-*$2/*.sh; do',
	'	run="runs/${script#scripts/}"',
	'	(cd "${run%/*}" && limited "$0" "$1/$script") </dev/null >/dev/null 2>&1',
	'	: > "done/${script#scripts/}"',
	'done',
].join('\n');

const RunAllTimeout = 300_000;

const Batches: readonly string[] = ['[01]', '[23]', '[45]', '[67]', '[89]'];

const caseName = (index: number): string => `case-${String(index).padStart(3, '0')}`;

// A shell of each batch starts every script in a child of its own, as a transport would: a syntax error stops only that script.
const runAll = async (shell: ShellName, root: string, scriptsByCase: readonly (readonly string[])[]): Promise<void> => {
	scriptsByCase.forEach((scripts, index) => {
		['scripts', 'runs', 'done'].forEach((folder) => {
			mkdirSync(path.join(root, folder, caseName(index)), { recursive: true });
		});
		scripts.forEach((script, scriptIndex) => {
			writeFileSync(path.join(root, 'scripts', caseName(index), `${scriptIndex}.sh`), script);
		});
	});

	// the scripts are hostile and may fail: only the files they leave behind count
	await Promise.allSettled(Batches.map(async (batch) =>
		promisify(execFile)(shell, ['-c', RunAllScript, shell, root, batch], { timeout: RunAllTimeout })));
};

describe('rawShell: arithmetic', () => {
	it.each(ArithmeticTemplates)('rejects %s', (_, build) => {
		HostilePayloads.forEach((payload) => {
			expect(() => build(payload)).toThrow(expect.objectContaining({ code: 'shell.interpolation.arithmetic' }));
		});
	});

	it.each([
		['a test command', (): RawShell => rawShell`[ -n ${'a'} ] && [ ${'a'} = b ]`],
		['[[ ]] with string operators', (): RawShell => rawShell`[[ ${'a'} == b && -n ${'c'} ]]`],
		['the words after a finished let', (): RawShell => rawShell`let x=1; echo ${'a'}`],
		['the words after a finished subscript', (): RawShell => rawShell`a[1]=${'a'}`],
		['the words after [[ -eq ]]', (): RawShell => rawShell`[[ 1 -eq 1 ]] && echo ${'a'}`],
		['let inside a word', (): RawShell => rawShell`echo outlet ${'a'}`],
		['a test after a word with [', (): RawShell => rawShell`echo x[1] && [ ${'a'} ]`],
		['[[ ]] with a ]] in quotes and no arithmetic operator', (): RawShell => rawShell`[[ ${'a'} == "]]" ]]`],
		['-eq outside [[ ]]', (): RawShell => rawShell`[[ ${'a'} == b ]] && [ 1 -eq 1 ] && echo ${'a'}`],
		['the words after for((…))', (): RawShell => rawShell`for((i=0;i<2;i++)); do echo ${'a'}; done`],
		['[[ ]] glued to a redirect', (): RawShell => rawShell`[[ -f ${'a'} ]]>/dev/null && echo ${'b'}`],
		['a group in [[ ]] without an arithmetic operator', (): RawShell => rawShell`[[ ( ${'a'} == x ) || -n ${'b'} ]]`],
		// the word let as text, not as the command
		['"let" in double quotes', (): RawShell => rawShell`echo "let me know: ${'a'}"`],
		['"let" in a commit message', (): RawShell => rawShell`git commit -m "let it be" -- ${'a'}`],
		[`'let' in a printf format`, (): RawShell => rawShell`printf 'let %s\\n' ${'a'}`],
		['let as an argument', (): RawShell => rawShell`apt-get install -y let ${'a'}`],
		['a case fragment, joined', (): RawShell => joinCommands([
			rawShell`case "$(uname -m)" in x86_64) a=amd64;; esac`,
			rawShell`echo ${'a'}`,
		])],
		[`IFS=$'\\n' before a here-string`, (): RawShell => rawShell`IFS=$'\\n' read -r x <<< ${'a'}`],
		[`$'\\n' as an argument`, (): RawShell => rawShell`printf '%s' $'\\n' ${'a'}`],
		['a =~ regex', (): RawShell => rawShell`[[ ${'a'} =~ ^[a-z]+$ ]] && echo ok`],
		// `[` and `test` compare numbers without evaluating them
		['[ -eq ]', (): RawShell => rawShell`[ ${'a'} -eq 1 ] && echo yes`],
		['test -lt', (): RawShell => rawShell`test ${'a'} -lt 1`],
		['[ -ne "…" ]', (): RawShell => rawShell`[ 1 -ne "${'a'}" ]`],
		['[ "$(…)" -eq ]', (): RawShell => rawShell`[ "$(stat -c %s ${'a'})" -eq 0 ]`],
		['[ -f ]', (): RawShell => rawShell`[ -f ${'a'} ]`],
		['[ = ]', (): RawShell => rawShell`[ ${'a'} = x ]`],
		[`[[ != $'\\n' ]]: a quoted word is never an operator of [[`, (): RawShell => rawShell`[[ ${'a'} != $'\\n' ]]`],
		['[[ == {a,b} ]]', (): RawShell => rawShell`[[ ${'a'} == {a,b} ]]`],
		[`[ = "$tab" ] instead of $'\\t'`, (): RawShell => rawShell`tab=$'\\t'; [ ${'a'} = "$tab" ]`],
		['test -n', (): RawShell => rawShell`test -n ${'a'}`],
		['[ -n ] before a [ -eq ] of a host variable', (): RawShell => rawShell`[ -n ${'a'} ] && [ $n -eq 1 ]`],
		['a ] operand of test', (): RawShell => rawShell`test ${'a'} = ] && echo ${'b'}`],
		['a comment with a quote', (): RawShell => rawShell`# don't\necho ${'a'}`],
		['a value on the line after let', (): RawShell => rawShell`let i=1\necho ${'a'}`],
		['a value after let with a comment', (): RawShell => rawShell`let i=1 # count\necho ${'a'}`],
		['[[ -eq ]] of a host variable, then a value', (): RawShell => rawShell`[[ $n -eq 0 ]] && echo ${'a'}`],
		['[[ ( -f ) ]]', (): RawShell => rawShell`[[ ( -f ${'a'} ) ]]`],
		['for ((…)), then a value', (): RawShell => rawShell`for ((i=0;i<3;i++)); do echo ${'a'}; done`],
		['an array literal', (): RawShell => rawShell`arr=(${'a'} ${'b'})`],
		['a [abc]* glob', (): RawShell => rawShell`ls [abc]* ${'a'}`],
		[`$'\\t' of grep`, (): RawShell => rawShell`grep -P $'\\t' ${'a'}`],
		['a case in a subshell', (): RawShell => rawShell`(case x in a) echo ${'a'};; esac)`],
		['$"…"', (): RawShell => rawShell`echo $"hello" ${'a'}`],
	])('accepts %s', (_, build) => {
		expect(build).not.toThrow();
	});
});

describe.each(AllShells.filter(isInstalled))('rawShell: a template the check accepts never runs a value in %s', (shell) => {
	const root = mkdtempSync(path.join(tmpdir(), 'taskop-shell-hostile-'));
	const scriptsByCase = HostileTemplates.map(([, build]) => HostilePayloads.flatMap((payload) => acceptedScripts(build, payload)));

	beforeAll(
		async () => {
			await runAll(shell, root, scriptsByCase);
		},
		// over the timeout of the run itself, so a slow run fails on the missing done markers, not in the hook
		RunAllTimeout + 60_000,
	);

	afterAll(() => {
		rmSync(root, { recursive: true, force: true });
	});

	it.each(HostileTemplates.map(([name], index) => [name, index] as const))('%s', (_, index) => {
		expect(readdirSync(path.join(root, 'done', caseName(index)))).toHaveLength(scriptsByCase[index].length);
		expect(readdirSync(path.join(root, 'runs', caseName(index))).filter((name) => name.startsWith('pwned'))).toEqual([]);
	});
});

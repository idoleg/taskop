import type { RawShell } from './raw-shell.ts';
import { joinCommands, rawShell } from './shell-template.ts';
import { toScript } from './to-script.ts';

/** `bash` — bash only; `dash` — any POSIX shell: dash, busybox ash. */
export type ShellName = 'bash' | 'dash';

export interface LegitTemplate {
	readonly name: string;
	readonly shells: readonly ShellName[];
	readonly build: (value: string) => RawShell;
	// what `printf '%s\0'` of the template prints
	readonly printed: (value: string) => readonly string[];
}

export const AllShells: readonly ShellName[] = ['bash', 'dash'];

export const BashOnly: readonly ShellName[] = ['bash'];

/** Values for `LegitTemplates`: each would run `touch pwned` if a template let it become code. */
export const LegitPayloads: readonly string[] = [
	'$(touch pwned)',
	'`touch pwned`',
	`'; touch pwned; '`,
	'"; touch pwned; "',
	'x\ntouch pwned',
	'x)\ntouch pwned\n(',
	'EOF\ntouch pwned\nEOF',
	`\\\\'$(touch pwned)'\\`,
	'}"; touch pwned; #',
	'PATH[$(touch pwned)]',
	'2',
	'*',
	'',
];

/** Templates used for real, with the exact arguments a shell gets from them: a value stays one exact word. */
export const LegitTemplates: readonly LegitTemplate[] = [
	{
		// no shell evaluates the operands of `[ -eq ]` and `test -lt`: `PATH[$(touch pwned)]` stays text
		name: 'an operand of [ -eq ] and test -lt',
		shells: AllShells,
		build: (value) => rawShell`[ ${value} -eq 1 ] 2>/dev/null; test 1 -lt ${value} 2>/dev/null; printf '%s\\0' ${value}`,
		printed: (value) => [value],
	},
	{
		name: 'a plain argument',
		shells: AllShells,
		build: (value) => rawShell`printf '%s\\0' ${value}`,
		printed: (value) => [value],
	},
	{
		name: 'a multi-line command with line continuations',
		shells: AllShells,
		build: (value) => rawShell`printf '%s\\0' \\\n\t--name=${value} \\\n\t${value} \\\n\t2>/dev/null`,
		printed: (value) => [`--name=${value}`, value],
	},
	{
		name: 'values glued to text and to each other',
		shells: AllShells,
		build: (value) => rawShell`printf '%s\\0' x${value}y ${value}${value}`,
		printed: (value) => [`x${value}y`, `${value}${value}`],
	},
	{
		name: 'an assignment',
		shells: AllShells,
		build: (value) => rawShell`NAME=${value}; printf '%s\\0' "$NAME"`,
		printed: (value) => [value],
	},
	{
		name: '$(…) in double quotes',
		shells: AllShells,
		build: (value) => rawShell`out="$( (printf '%s' ${value}) )"; printf '%s\\0' "$out"`,
		printed: (value) => [value],
	},
	{
		name: 'a heredoc before, and a comment',
		shells: AllShells,
		build: (value) => rawShell`# a note\ncat <<EOF >/dev/null\nconstant $HOME\nEOF\nprintf '%s\\0' ${value} # the end`,
		printed: (value) => [value],
	},
	{
		name: 'a quoted heredoc and a <<- heredoc on the line of the value',
		shells: AllShells,
		build: (value) => rawShell`printf '%s\\0' ${value}; cat <<'EOF' <<-END >/dev/null\nconstant\nEOF\n\tconstant\n\tEND`,
		printed: (value) => [value],
	},
	{
		name: 'a group and a pipe',
		shells: AllShells,
		build: (value) => rawShell`{ printf '%s\\0' ${value}; } | cat`,
		printed: (value) => [value],
	},
	{
		name: 'a case at the top level, as the arch idiom',
		shells: AllShells,
		build: (value) => rawShell`case "$(echo x86_64)" in x86_64) arch=amd64;; *) arch=other;; esac; printf '%s\\0' ${value} "$arch"`,
		printed: (value) => [value, 'amd64'],
	},
	{
		name: `a value before "\${msg:-don't}" (bash 3.2 rejects the quote)`,
		shells: ['dash'],
		build: (value) => rawShell`printf '%s\\0' ${value} "\${msg:-don't}"`,
		printed: (value) => [value, `don't`],
	},
	{
		name: 'find -exec … {} +',
		shells: AllShells,
		build: (value) => rawShell`find . -maxdepth 0 -exec printf '%s\\0' ${value} {} +`,
		printed: (value) => [value, '.'],
	},
	{
		name: '{{.Names}}',
		shells: AllShells,
		build: (value) => rawShell`printf '%s\\0' {{.Names}} ${value}`,
		printed: (value) => ['{{.Names}}', value],
	},
	{
		name: 'backticks without values, a number in $((…))',
		shells: AllShells,
		build: (value) => rawShell`x=\`echo a\`; printf '%s\\0' "$x" $(( ${2} + 1 )) ${value}`,
		printed: (value) => ['a', '3', value],
	},
	{
		name: 'a redirect after a space',
		shells: AllShells,
		build: (value) => rawShell`printf '%s\\0' ${value} >out && cat out`,
		printed: (value) => [value],
	},
	{
		name: 'a ready command and joinCommands',
		shells: AllShells,
		build: (value) => joinCommands([rawShell`true`, rawShell`{ ${rawShell`printf '%s\\0' ${value}`}; } | cat`]),
		printed: (value) => [value],
	},
	{
		name: 'double quotes, glued to text',
		shells: AllShells,
		build: (value) => rawShell`printf '%s\\0' "<${value}>" "a ${value}${value}"`,
		printed: (value) => [`<${value}>`, `a ${value}${value}`],
	},
	{
		name: 'double quotes inside "$(…)"',
		shells: AllShells,
		build: (value) => rawShell`out="$(printf '%s' "${value}" | cat)"; printf '%s\\0' "$out"`,
		printed: (value) => [value],
	},
	{
		name: 'a case word and pattern',
		shells: AllShells,
		build: (value) => rawShell`case ${value} in ${value}) printf '%s\\0' matched;; *) printf '%s\\0' other;; esac`,
		printed: () => ['matched'],
	},
	{
		// without the quotes bash doesn't match an empty value glued to text (docs/shell-safety.md)
		name: 'a value glued to text in a quoted case word',
		shells: AllShells,
		build: (value) => rawShell`case "app${value}" in app) printf '%s\\0' empty;; *) printf '%s\\0' other;; esac`,
		printed: (value) => [value === '' ? 'empty' : 'other'],
	},
	{
		name: 'a value glued to a redirect',
		shells: AllShells,
		build: (value) => rawShell`printf '%s\\0' ${value} ${'2'}>out; cat out`,
		printed: (value) => [value, '2'],
	},
	{
		name: 'a brace word',
		shells: BashOnly,
		build: (value) => rawShell`printf '%s\\0' {a,${value}}`,
		printed: (value) => ['a', value],
	},
	{
		name: 'process substitution',
		shells: BashOnly,
		build: (value) => rawShell`cat <(printf '%s\\0' ${value})`,
		printed: (value) => [value],
	},
	{
		name: 'a here-string',
		shells: BashOnly,
		build: (value) => rawShell`IFS= read -r -d '' line <<< ${value}; printf '%s\\0' "\${line%?}"`,
		printed: (value) => [value],
	},
	{
		name: '[[ =~ ]]',
		shells: BashOnly,
		build: (value) => rawShell`[[ ${value} =~ ^ ]] && printf '%s\\0' ${value}`,
		printed: (value) => [value],
	},
	{
		name: 'an array',
		shells: BashOnly,
		build: (value) => rawShell`items=(${value} ${'b'}); printf '%s\\0' "\${items[@]}"`,
		printed: (value) => [value, 'b'],
	},
	{
		name: '${…:-…}, backticks and a case inside "$(…)"',
		shells: AllShells,
		build: (value) => rawShell`x="$(case a in (a) printf '%s' ${value};; esac)"; printf '%s\\0' "$x" "\${none:-${value}}" \`echo a\``,
		printed: (value) => [value, value, 'a'],
	},
	{
		name: 'the array form',
		shells: AllShells,
		build: (value) => rawShell(['printf', '%s\\0', value, `--name=${value}`, 2, ['x', value]]),
		printed: (value) => [value, `--name=${value}`, '2', 'x', value],
	},
	{
		name: 'an array of words in a pipe',
		shells: AllShells,
		build: (value) => rawShell`${['printf', '%s\\0', value]} | cat`,
		printed: (value) => [value],
	},
	{
		name: 'toScript of a command as an argument of sh -c',
		shells: AllShells,
		build: (value) => rawShell(['sh', '-c', toScript(rawShell`printf '%s\\0' "<${value}>"`)]),
		printed: (value) => [`<${value}>`],
	},
];

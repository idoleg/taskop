import type { ShellErrorDetails, ShellValueType } from 'taskop-shell/errors';

import { formatNames, formatOutputPlace } from './format-list.ts';
import type { MessageCatalog } from './messages.types.ts';

const atLine = (line: number | undefined): string => (line === undefined ? '' : `line ${line}: `);

const ValueTypeNames: ReadonlyMap<ShellValueType, string> = new Map([
	['nested-array', 'a nested array'],
	['non-finite-number', 'NaN or Infinity'],
]);

const UnquoteHint = 'move the value out of the single quotes, or use double quotes';

/** The texts of the codes of `taskop-shell`. */
export const ShellMessages: MessageCatalog<ShellErrorDetails> = {
	'shell.output.not-json': ({ command, hostName, line }) => `${formatOutputPlace(command, hostName)}${atLine(line)}not JSON`,
	'shell.output.schema': ({ command, hostName, line, errors }) => (
		`${formatOutputPlace(command, hostName)}${atLine(line)}unexpected JSON: ${errors}`
	),
	'shell.output.few-fields': ({ command, hostName, line, columns }) => (
		`${formatOutputPlace(command, hostName)}line ${line}: fewer fields than expected (${columns})`
	),
	'shell.output.not-number': ({ command, hostName, field }) => `${formatOutputPlace(command, hostName)}${field} is not a number`,
	'shell.output.passwd-fields': ({ command, hostName, fields }) => (
		`${formatOutputPlace(command, hostName)}a passwd line has ${fields} fields instead of 7`
	),
	'shell.output.missing-field': ({ command, hostName, field }) => `${formatOutputPlace(command, hostName)}no field ${field}`,
	'shell.output.missing-port': ({ command, hostName, line }) => (
		`${formatOutputPlace(command, hostName)}line ${line}: no port in the local address`
	),
	'shell.output.unit-blocks': ({ command, hostName, blocks, units }) => (
		`${formatOutputPlace(command, hostName)}${blocks} blocks for ${units} units`
	),
	'shell.output.empty-boot-id': ({ command, hostName }) => `${formatOutputPlace(command, hostName)}empty boot id`,
	'shell.output.no-size-line': ({ command, hostName }) => `${formatOutputPlace(command, hostName)}no size line`,
	'shell.output.no-sha256': ({ command, hostName }) => `${formatOutputPlace(command, hostName)}the first line is not a sha256`,
	'shell.output.no-reboot-mark': ({ command, hostName }) => `${formatOutputPlace(command, hostName)}the first line is not a mark`,
	'shell.output.no-filesystem': ({ command, hostName }) => `${formatOutputPlace(command, hostName)}no filesystem`,
	'shell.output.uname-fields': ({ command, hostName }) => (
		`${formatOutputPlace(command, hostName)}expected three fields: name, kernel, architecture`
	),
	'shell.output.no-passwd-or-group': ({ command, hostName }) => (
		`${formatOutputPlace(command, hostName)}neither a passwd nor a group line`
	),
	'shell.interpolation.single-quotes': ({ position }) => (
		`Interpolation ${position} is inside single quotes of the template: ${UnquoteHint}`
	),
	'shell.interpolation.comment': ({ position }) => (
		`Interpolation ${position} is inside a comment of the template: a new line in the value would continue the command`
	),
	'shell.interpolation.heredoc': ({ position }) => (
		`Interpolation ${position} is inside a quoted heredoc (<<'EOF') or is its delimiter: nothing is expanded there — `
		+ 'use <<EOF, or pass the data through `input`'
	),
	'shell.interpolation.backticks': ({ position }) => (
		`Interpolation ${position} is inside backticks of the template: they strip backslashes before the body is read `
		+ 'again, so the quoting of the value doesn\'t hold — use $(…) instead'
	),
	'shell.interpolation.escaped': ({ position }) => (
		`Interpolation ${position} follows a backslash in the template: it would escape the $ of the reference to the value `
		+ '— remove the backslash'
	),
	'shell.interpolation.dollar': ({ position }) => (
		`Interpolation ${position} follows a $ in the template: the value would become a shell expansion — `
		+ 'put a shell variable into the template text, or raw() for your own code'
	),
	'shell.interpolation.tilde': ({ position }) => (
		`Interpolation ${position} follows a ~ in the template: the value would become a home directory — `
		+ 'write the home directory out ("$HOME"/${} or ~user/${}), or build the whole path in TypeScript'
	),
	'shell.interpolation.arithmetic': ({ position }) => (
		`Interpolation ${position} is inside an arithmetic expression of the template ($((…)), ((…)), let, an array `
		+ 'subscript, [[ -eq ]], [[ -v ]] or [[ -R ]], [ -v ] or test -v, or $(…) inside them; or after a word that '
		+ 'may be let or -v: quoted, $\'…\' with escapes, {a,b}): a subscript in the value would run there — '
		+ 'compute the number in TypeScript and pass it as a number, assign $(…) to a variable first '
		+ '(n=$(wc -l < ${}); [[ $n -gt 0 ]]), split [[ … ]] so the value and -eq are in separate tests, or compare '
		+ 'numbers with [ … -eq … ], which does not evaluate them'
	),
	'shell.interpolation.parameter-expansion': ({ position }) => (
		`Interpolation ${position} is inside \${…} of the template: the quoting of the value doesn't hold there — `
		+ 'compute the value in TypeScript, or assign it to a shell variable first (v=${}; echo "${v:-x}")'
	),
	'shell.interpolation.case': ({ position }) => (
		`Interpolation ${position} comes after a \`case\` inside parentheses of the template: where they end can't be told `
		+ 'reliably — write the case at the top level (case … esac; cmd ${}), compute the value in TypeScript '
		+ 'or split the command'
	),
	'shell.interpolation.unknown': ({ position }) => (
		`Interpolation ${position} comes after a construct of the template the check doesn't model exactly (such as a `
		+ 'line continuation glued to a word, an unusual heredoc delimiter, a heredoc line that only starts with the '
		+ 'delimiter, quotes inside "${…}", << in arithmetic, in a test or in an extglob pattern, a [[ without ]], a ) in '
		+ 'a test outside a group, a ( in [ or test, a redirect among the words of let, a comment in a word-start '
		+ '[ glob, quotes or $(…) left open at the end; the full list is in docs/shell-safety.md) — '
		+ 'simplify that part or split the command'
	),
	'shell.value.nul': ({ position }) => `Interpolation ${position} contains NUL: such an argument can't be passed to a command`,
	'shell.value.type': ({ position, type }) => {
		const what = ValueTypeNames.get(type) ?? type;

		return `Interpolation ${position} is ${what}: a command takes a string, a finite number, an array of them or raw()`;
	},
	'shell.programs.invalid-names': ({ names }) => `programs: invalid program names: ${formatNames(names)}`,
	'shell.archive.invalid-path': ({ path }) => `archive: name a directory or a file, not «${path}»`,
};

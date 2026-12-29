import type { ShellErrorDetails, ShellValueType } from 'taskop-shell/errors';

import { formatNames, formatOutputPlace } from './format-list.ts';
import type { MessageCatalog } from './messages.types.ts';

const atLine = (line: number | undefined): string => (line === undefined ? '' : `line ${line}: `);

const ValueTypeNames: ReadonlyMap<ShellValueType, string> = new Map([
	['nested-array', 'a nested array'],
	['non-finite-number', 'NaN or Infinity'],
]);

const UnquoteHint = 'move the value out of the single quotes, or use double quotes';

/** English messages for the `taskop-shell` codes. */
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
		`Interpolation ${position} is inside a comment of the template: the shell never reads it`
	),
	'shell.interpolation.heredoc': ({ position }) => (
		`Interpolation ${position} is inside a heredoc of the template: pass the data through \`input\``
	),
	'shell.interpolation.escaped': ({ position }) => (
		`Interpolation ${position} follows a backslash or a $ in the template, which would change what it means — `
		+ 'remove it, or put a shell variable into the template text'
	),
	'shell.interpolation.arithmetic': ({ position }) => (
		`Interpolation ${position} is inside arithmetic of the template ($((…)), ((…)) or [[ … -eq … ]]): bash would run `
		+ 'a $(…) in a subscript of the value — pass a number instead of a string, or compare with [ … -eq … ]'
	),
	'shell.value.nul': ({ position }) => `Interpolation ${position} contains NUL: such an argument can't be passed to a command`,
	'shell.value.type': ({ position, type }) => {
		const what = ValueTypeNames.get(type) ?? type;

		return `Interpolation ${position} is ${what}: a command takes a string, a finite number, an array of them or raw()`;
	},
	'shell.command.empty': () => 'The command is an empty array: its first item is the program to run',
	'shell.programs.invalid-names': ({ names }) => `programs: invalid program names: ${formatNames(names)}`,
	'shell.docker.invalid-env-names': ({ names }) => `secretEnvNames: invalid names of environment variables: ${formatNames(names)}`,
	'shell.archive.invalid-path': ({ path }) => `archive: name a directory or a file, not «${path}»`,
};

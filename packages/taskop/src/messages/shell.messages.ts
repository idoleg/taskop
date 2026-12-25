import type { ShellErrorDetails } from 'taskop-shell/errors';

import { formatNames, formatOutputPlace } from './format-list.ts';
import type { MessageCatalog } from './messages.types.ts';

const atLine = (line: number | undefined): string => (line === undefined ? '' : `line ${line}: `);

const UnquoteHint = 'the value is quoted by itself — remove the quotes around ${}';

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
	'shell.interpolation.double-quotes': ({ position }) => (
		`Interpolation ${position} is inside double quotes of the template: \`$(…)\` of the value would run there — ${UnquoteHint}`
	),
	'shell.interpolation.comment': ({ position }) => (
		`Interpolation ${position} is inside a comment of the template: a new line in the value would continue the command`
	),
	'shell.interpolation.heredoc': ({ position }) => (
		`Interpolation ${position} is inside the body of a heredoc: the delimiter line in the value would end it and the rest `
		+ 'would run — pass the data through `input`'
	),
	'shell.value.nul': ({ position }) => `Interpolation ${position} contains NUL: such an argument can't be passed to a command`,
	'shell.value.type': ({ position, type }) => {
		const what = type === 'nested-array' ? 'a nested array' : type;

		return `Interpolation ${position} is ${what}: a command takes a string, a finite number, an array of them or raw()`;
	},
	'shell.programs.invalid-names': ({ names }) => `programs: invalid program names: ${formatNames(names)}`,
	'shell.archive.invalid-path': ({ path }) => `archive: name a directory or a file, not «${path}»`,
};

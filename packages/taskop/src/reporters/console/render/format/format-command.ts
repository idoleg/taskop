import type { CommandFinishedEvent, CommandStartedEvent, StepFinishedEvent, StructuredPatch } from 'taskop-core/client';

import { cliText } from '../../../../messages/index.ts';

import { StepIndent } from '../../console-reporter.constants.ts';

import type { Colors } from '../../../../format/index.ts';
import type { RenderContext } from '../render-handlers.types.ts';

//// Patch

const paintPatchLine = (line: string, colors: Colors): string => {
	if (line.startsWith('+')) {
		return colors.green(line);
	}

	if (line.startsWith('-')) {
		return colors.red(line);
	}

	return colors.dim(line);
};

// Paints a patch in the unified form. Events carry a structured patch, not text: this form is built only here.
const formatPatch = (patch: StructuredPatch, colors: Colors): string[] => [
	colors.dim(`--- ${patch.oldFileName}`),
	colors.dim(`+++ ${patch.newFileName}`),
	...patch.hunks.flatMap((hunk) => [
		colors.cyan(`@@ -${hunk.oldStart},${hunk.oldLines} +${hunk.newStart},${hunk.newLines} @@`),
		...hunk.lines.map((line) => paintPatchLine(line, colors)),
	]),
];

//// Commands

// a script is collapsed to its first line without `--verbose`; with it every line gets the host prefix,
// otherwise the lines after the first start at column 0 and read as output
const commandLines = (text: string, verbose: boolean): readonly string[] => {
	const lines = text.trimEnd().split('\n');
	const script = lines.slice(Math.max(lines.findIndex((item) => item.trim() !== ''), 0));

	if (verbose) {
		return script;
	}

	return [script.length > 1 ? `${script[0].trim()} …` : script[0].trim()];
};

/** A finished command with its duration: `$ apt-get install -y ufw  2.3s`. */
export const formatCommandFinished = (
	event: CommandFinishedEvent,
	started: CommandStartedEvent,
	indent: string,
	{
		theme,
		colors,
		line,
		verbose,
	}: RenderContext,
): string[] => {
	const stopped = event.reason ? colors.red(` (${cliText('cli.command.stopped', { reason: event.reason })})`) : '';
	const exitCode = event.exitCode !== null && event.exitCode !== 0 ? colors.red(` exit ${event.exitCode}`) : '';
	const ending = `  ${theme.duration(event.durationMs)}${exitCode}${stopped}`;

	if (started.name !== undefined && !verbose) {
		return [line(event.hostName, `${indent}${started.name}${ending}`)];
	}

	const lines = commandLines(started.command, verbose);

	// `$ ` is two columns: the next lines of a script are aligned under its first one
	return lines.map((text, index) => line(
		event.hostName,
		`${indent}${index === 0 ? `${colors.dim('$')} ` : '  '}${text}${index === lines.length - 1 ? ending : ''}`,
	));
};

//// Steps

/** A finished step that isn't shown as a command, with its patch. */
export const formatStep = (
	event: StepFinishedEvent,
	indent: string,
	{
		colors,
		line,
		outcome,
		verbose,
	}: RenderContext,
): string[] => {
	const ignored = event.ignored ? colors.dim(` ${cliText('cli.step.error-ignored')}`) : '';
	const patch = event.diff ? formatPatch(event.diff, colors) : [];
	// a command that didn't run (`--check`) is named by its text
	const [name, ...script] = commandLines(event.name, verbose);

	return [
		line(event.hostName, `${indent}${outcome(name, event.status, event.durationMs, ignored)}`),
		...script.map((text) => line(event.hostName, `${indent}${StepIndent}${text}`)),
		...patch.map((text) => line(event.hostName, `${indent}${StepIndent}${text}`)),
	];
};

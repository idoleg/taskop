import { Command, CommanderError, Help } from 'commander';
import picocolors from 'picocolors';

import { formatLeader } from '../format/index.ts';
import { cliText } from '../messages/index.ts';
import { SymbolsLegend } from '../views/index.ts';

import { ExitCode } from './cli.constants.ts';
import type { CommonOptions } from './cli.types.ts';
import type { CliCommand } from './commands/define-command.ts';
import { addCommonOptions } from './commands/shared-options.ts';

export interface ProgramOutput {
	writeOut: (text: string) => void;
	writeErr: (text: string) => void;
	// the help is in colors only on a terminal; commander strips them otherwise
	readonly hasColors?: boolean;
}

export interface ParsedCommand {
	readonly kind: 'command';
	readonly command: CliCommand;
	readonly args: readonly unknown[];
	readonly options: CommonOptions;
}

// nothing to run: the help was printed or the arguments are wrong
export interface ParsedExit {
	readonly kind: 'exit';
	readonly exitCode: number;
}

export type ParsedCli = ParsedCommand | ParsedExit;

// always on: commander strips the colors itself for an output without them (`getOutHasColors`)
const HelpColors = picocolors.createColors(true);
// the indent of an item in the help of commander
const HelpItemIndent = '  ';

// The item of commander with dots from the term to its description, as in `taskop list`. Its padding is replaced
// on the first line only: the wrapping of the description stays commander's.
function formatItemWithLeader(this: Help, term: string, termWidth: number, description: string, helper: Help): string {
	const item = Help.prototype.formatItem.call(this, term, termWidth, description, helper);
	const head = `${HelpItemIndent}${term}`;
	const padding = termWidth - helper.displayWidth(term);
	const gap = ' '.repeat(padding + 2);

	if (!description || !item.startsWith(`${head}${gap}`)) {
		return item;
	}

	return `${head}${formatLeader(padding, HelpColors.dim)}${item.slice(head.length + gap.length)}`;
}

// the same colors as the legend after it: commands — cyan, options — green, arguments — yellow
const HelpStyles: Partial<Help> = {
	styleTitle: (title) => HelpColors.bold(title),
	styleCommandText: (text) => HelpColors.cyan(text),
	styleSubcommandText: (text) => HelpColors.cyan(text),
	styleOptionText: (text) => HelpColors.green(text),
	styleArgumentText: (text) => HelpColors.yellow(text),
	formatItem: formatItemWithLeader,
};

const buildProgram = (
	commands: readonly CliCommand[],
	output: ProgramOutput,
	onCommand: (parsed: ParsedCommand) => void,
): Command => {
	const program = new Command('taskop')
		.description(cliText('cli.help.program'))
		.configureOutput({
			writeOut: output.writeOut,
			writeErr: output.writeErr,
			// by default commander asks `process.stdout`, not the output of this invocation
			getOutHasColors: () => output.hasColors ?? false,
			getErrHasColors: () => false,
		})
		// before the commands: they inherit it
		.configureHelp(HelpStyles)
		.exitOverride()
		.showHelpAfterError(cliText('cli.help.after-error'))
		.addHelpText('after', SymbolsLegend);

	commands.forEach((command) => {
		command
			.configure(addCommonOptions(program.command(command.name)))
			.description(command.description)
			.action((...values: unknown[]) => {
				// commander passes the positional arguments, then the options and the command itself
				onCommand({ kind: 'command', command, args: values.slice(0, -2), options: values.at(-2) as CommonOptions });
			});
	});

	return program;
};

/**
 * Parses `argv` into the command to run; running it is up to the caller. Without arguments prints the help.
 * Returns an exit code instead of exiting: argument errors are `2`, help is `0`.
 */
export const parseCli = (argv: readonly string[], commands: readonly CliCommand[], output: ProgramOutput): ParsedCli => {
	let parsed: ParsedCommand | undefined;
	const program = buildProgram(
		commands,
		output,
		(command) => {
			parsed = command;
		},
	);

	if (argv.length === 0) {
		// unlike `helpInformation`, with the texts of `addHelpText` and the colors stripped for an output without them
		program.outputHelp();

		return { kind: 'exit', exitCode: ExitCode.Success };
	}

	try {
		program.parse([...argv], { from: 'user' });
	} catch (error) {
		if (error instanceof CommanderError) {
			return { kind: 'exit', exitCode: error.exitCode === 0 ? ExitCode.Success : ExitCode.Usage };
		}

		throw error;
	}

	return parsed ?? { kind: 'exit', exitCode: ExitCode.Success };
};

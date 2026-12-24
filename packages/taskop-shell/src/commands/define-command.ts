import type { Command, CommandDefinition, CommandOutput } from './command.types.ts';

const DefaultExitCodes: readonly number[] = [0];

/**
 * Describes one shell command: how to call it, how to read the answer, what it needs on the host.
 * Runs nothing: `invoke` of the core executes it. `Args` come from `build`, `Result` from `parse`;
 * without `parse` the result is the `CommandOutput`.
 */
export const defineCommand = <const ReadOnly extends boolean, Args = void, Result = CommandOutput>(
	definition: CommandDefinition<Args, Result, ReadOnly>,
): Command<Args, Result, ReadOnly> => ({
	programs: [],
	exitCodes: DefaultExitCodes,
	quiet: false,
	secretStdout: false,
	signature: definition.name,
	parse: (output) => output as Result,
	...definition,
});

import path from 'node:path';

import { ConfigFileName, createTaskop, findConfigFile } from 'taskop-core/client';
import type { ConfigLoadInfo, FileConfigSource, Taskop } from 'taskop-core/client';

import { CliError, cliText, renderError } from '../../messages/index.ts';

import { ExitCode } from '../cli.constants.ts';
import type { CliEnvironment, CommonOptions } from '../cli.types.ts';

const formatConfigLoad = ({ path: filePath, loader, durationMs }: ConfigLoadInfo, cwd: string): string => (
	cliText('cli.session.config-loaded', { path: path.relative(cwd, filePath) || filePath, durationMs, loader })
);

// `--config` resolves against the current directory; without it taskop.config.ts is searched from there upwards.
const resolveConfigSource = (environment: CliEnvironment, options: CommonOptions): FileConfigSource => {
	const { cwd } = environment;
	const filePath = options.config === undefined
		? findConfigFile(cwd)
		: path.resolve(cwd, options.config);

	if (filePath === undefined) {
		throw new CliError('cli.config.not-found', { fileName: ConfigFileName, cwd });
	}

	return {
		loader: options.loader ?? 'node',
		directory: path.dirname(filePath),
		fileName: path.basename(filePath),
	};
};

// Any error while loading is a configuration error (exit code 2): the message is printed, `undefined` returned.
// The note about the loaded config goes to stderr: stdout is what the command prints.
const openTaskop = async (environment: CliEnvironment, options: CommonOptions): Promise<Taskop | undefined> => {
	try {
		const taskop = await (environment.createTaskop ?? createTaskop)({
			source: resolveConfigSource(environment, options),
			isolation: 'none',
		});

		environment.stderr.write(`${formatConfigLoad(taskop.load, environment.cwd)}\n`);

		return taskop;
	} catch (error) {
		environment.stderr.write(`${renderError(error)}\n`);

		return undefined;
	}
};

/**
 * Opens a session of the facade for one command, runs the command in it and closes the session.
 * A config that can't be loaded ends with exit code 2 and the command isn't called.
 * `isolation: 'none'`: no reloads here, and a worker would only slow the start.
 */
export const withCliTaskop = async (
	environment: CliEnvironment,
	options: CommonOptions,
	command: (taskop: Taskop) => Promise<number>,
): Promise<number> => {
	const taskop = await openTaskop(environment, options);

	if (!taskop) {
		return ExitCode.Usage;
	}

	try {
		return await command(taskop);
	} finally {
		await taskop.close();
	}
};

import { rawShell, ShellArgumentError } from '../../shell/index.ts';

import type { RawShell } from '../../shell/index.ts';

import type { ComposeProject } from './docker-compose.types.ts';

const EnvNamePattern = /^[A-Za-z_]\w*$/;

export const composeFileArguments = ({ files = [], envFiles = [] }: ComposeProject): string[] => [
	...files.flatMap((file) => ['-f', file]),
	...envFiles.flatMap((envFile) => ['--env-file', envFile]),
];

// Relative `-f` and `--env-file` paths are resolved from the project directory, as on the host by hand.
export const composeCommand = (project: ComposeProject): RawShell =>
	rawShell`cd ${project.projectDirectory} && docker compose ${composeFileArguments(project)}`;

// `sh -c '<read the secrets>' sh <command>`: the command gets its arguments as argv, not through a shell string
export const withSecretEnv = (names: readonly string[], command: readonly string[]): string[] => {
	if (names.length === 0) {
		return [...command];
	}

	// the names are code of the script below
	const invalid = names.filter((name) => !EnvNamePattern.test(name));

	if (invalid.length > 0) {
		throw new ShellArgumentError('shell.docker.invalid-env-names', { names: invalid });
	}

	const reads = names.map((name) => `read -r ${name}; export ${name}; `).join('');

	return ['sh', '-c', `${reads}exec "$@"`, 'sh', ...command];
};

export const envArguments = (env: Readonly<Record<string, string>>): string[] =>
	Object.entries(env).flatMap(([name, value]) => ['-e', `${name}=${value}`]);

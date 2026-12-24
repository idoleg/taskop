import { parseDuration } from 'taskop-core';
import type { ComposeExecArgs, ComposeUpArgs, DockerRunArgs } from 'taskop-shell';

import { OperationError } from '../shared/index.ts';
import type { DockerEnvOwner } from '../shared/index.ts';

import type { ComposeUpOptions } from './docker.types.ts';
import type { ComposeExecContainer } from './exec/exec.types.ts';
import type { DockerRunContainer } from './run/run.types.ts';

const EnvNamePattern = /^[A-Za-z_]\w*$/;

// Neither line breaks nor `'` survive single quotes; there is no escape inside them.
const UnquotableValuePattern = /['\n\r]/;

export const assertEnvNames = (names: readonly string[], owner: DockerEnvOwner): void => {
	const invalid = names.filter((name) => !EnvNamePattern.test(name));

	if (invalid.length > 0) {
		throw new OperationError('operations.docker.invalid-env-names', { owner, names: invalid });
	}
};

/**
 * The text of an env file for compose, `NAME='value'` per line: compose takes a single-quoted value as is — no `${…}`
 * interpolation, escapes or `#` comments. A value with a `'` or a line break is an error that names only the variable:
 * the values are often secrets.
 * @example
 * await file(ctx).content({ path: '/srv/app/.env', content: composeEnvFile({ APP_HOST: 'app.example.com' }), mode: '0600' });
 */
export const composeEnvFile = (values: Readonly<Record<string, string>>): string => {
	const entries = Object.entries(values);

	assertEnvNames(entries.map(([name]) => name), 'composeEnvFile');

	const unquotable = entries
		.filter(([, value]) => UnquotableValuePattern.test(value))
		.map(([name]) => name);

	if (unquotable.length > 0) {
		throw new OperationError('operations.docker.unquotable-env-values', { names: unquotable });
	}

	return entries
		.map(([name, value]) => `${name}='${value}'\n`)
		.join('');
};

// compose takes whole seconds; a fraction is rounded up so that a short timeout does not become `0` (no timeout)
const waitSeconds = (wait: ComposeUpOptions['wait']): number | undefined => {
	if (wait === undefined || wait === false) {
		return undefined;
	}

	return wait === true ? 0 : Math.ceil(parseDuration(wait) / 1000);
};

export const composeUpArgs = ({ wait, ...options }: ComposeUpOptions): ComposeUpArgs => ({ ...options, waitSeconds: waitSeconds(wait) });

export const dockerRunArgs = ({ secretEnv = {}, env = {}, ...container }: DockerRunContainer): DockerRunArgs => {
	const secretEnvNames = Object.keys(secretEnv);

	assertEnvNames([...Object.keys(env), ...secretEnvNames], 'docker run');

	if (secretEnvNames.length > 0 && (container.command ?? []).length === 0) {
		throw new OperationError('operations.docker.secret-env-without-command', {});
	}

	return { ...container, env, secretEnvNames };
};

export const composeExecArgs = ({ secretEnv = {}, env = {}, ...container }: ComposeExecContainer): ComposeExecArgs => {
	const secretEnvNames = Object.keys(secretEnv);

	assertEnvNames([...Object.keys(env), ...secretEnvNames], 'docker compose exec');

	if (container.command.length === 0) {
		throw new OperationError('operations.docker.empty-exec-command', { service: container.service });
	}

	return { ...container, env, secretEnvNames };
};

// The lines the `sh -c 'read -r …'` of the command reads, then the stdin of the command itself.
export const secretEnvInput = (
	secretEnv: Readonly<Record<string, string>>,
	input: Buffer | string | undefined,
): Buffer | string | undefined => {
	const values = Object.values(secretEnv);

	if (values.some((value) => value.includes('\n'))) {
		throw new OperationError('operations.docker.multiline-secret-env', {});
	}

	if (values.length === 0) {
		return input;
	}

	const secrets = values.map((value) => `${value}\n`).join('');

	return Buffer.isBuffer(input) ? Buffer.concat([Buffer.from(secrets), input]) : `${secrets}${input ?? ''}`;
};

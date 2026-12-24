import type { LocalSecretKey, PreflightCheck } from 'taskop-core';

export interface EnvSecretsOptions {
	name: string;
	// `process.env` by default
	env?: Readonly<Record<string, string | undefined>>;
}

/** A secret source of environment variables of the machine running `taskop`; a preflight check of the run as well. */
export interface EnvSecrets extends PreflightCheck {
	/**
	 * Declares a key for an environment variable in the config, before the run. The first read loads all declared
	 * variables at once, and if any is missing, they all fail together.
	 * @example
	 * export const envSecrets = createEnvSecrets({ name: 'env' });
	 * export const registryToken = envSecrets.key('REGISTRY_TOKEN');
	 *
	 * // in a task
	 * await docker(ctx).login({ registry: 'registry.example.com', username: 'deploy', password: await registryToken.read(ctx) });
	 */
	key: (variableName: string) => LocalSecretKey;
}

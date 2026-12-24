import { maskSecret, runMemo } from 'taskop-core';
import type { AnyContext, RunContext, SecretValue } from 'taskop-core';

import { OperationError } from '../shared/index.ts';

import type { EnvSecrets, EnvSecretsOptions } from './env-secrets.types.ts';

/**
 * Secrets from environment variables; the first read loads and checks every declared key at once. Put it into
 * `preflight` of the config to check them before the first task.
 */
export const createEnvSecrets = ({ name, env = process.env }: EnvSecretsOptions): EnvSecrets => {
	const variableNames = new Set<string>();

	const loadAll = (ctx: AnyContext): ReadonlyMap<string, SecretValue> =>
		runMemo(ctx)
			.getOrSet(source, () => {
				const missing = [...variableNames].filter((variableName) => !env[variableName]);

				if (missing.length > 0) {
					throw new OperationError('operations.env-secrets.missing', { name, variables: missing });
				}

				return new Map([...variableNames].map((variableName) => [variableName, maskSecret(ctx, env[variableName] ?? '')]));
			});

	const source: EnvSecrets = {
		name,
		run: async (ctx: RunContext): Promise<void> => {
			loadAll(ctx);

			return Promise.resolve();
		},
		key: (variableName) => {
			variableNames.add(variableName);

			return {
				label: `${name}:${variableName}`,
				read: async (ctx): Promise<SecretValue> => {
					const value = loadAll(ctx).get(variableName);

					if (value === undefined) {
						throw new OperationError('operations.env-secrets.declared-late', { name, variable: variableName });
					}

					return Promise.resolve(value);
				},
			};
		},
	};

	return source;
};

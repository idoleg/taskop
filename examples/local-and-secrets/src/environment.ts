import { ask, defineTask, log } from 'taskop-core';
import { Type } from 'typebox';
import type { Static } from 'typebox';

const EnvironmentSchema = Type.Union([Type.Literal('staging'), Type.Literal('production')]);

type Environment = Static<typeof EnvironmentSchema>;

interface EnvironmentSettings {
	readonly domain: string;
	readonly replicas: number;
}

const Environments: Readonly<Record<Environment, EnvironmentSettings>> = {
	staging: { domain: 'staging.app.example.com', replicas: 1 },
	production: { domain: 'app.example.com', replicas: 3 },
};

export const environmentTask = defineTask({
	name: 'environment',
	description: 'Picks the environment to work on: asked in a terminal, or given with --var',
	vars: { environment: Type.Optional(EnvironmentSchema) },
	run: async (ctx, vars) => {
		let environment = vars.environment;

		if (environment === undefined) {
			environment = await ask(ctx).select<Environment>({
				message: 'Which environment?',
				options: [
					{ value: 'staging', label: 'staging', hint: Environments.staging.domain },
					{ value: 'production', label: 'production', hint: Environments.production.domain },
				],
				nonInteractiveHint: 'Give it with --var environment=staging (or production)',
			});
		}

		const { domain, replicas } = Environments[environment];

		log(ctx).table({
			title: `Environment ${environment}`,
			columns: [{ key: 'setting', label: 'setting' }, { key: 'value', label: 'value' }],
			rows: [{ setting: 'domain', value: domain }, { setting: 'replicas', value: replicas }],
		});
	},
});

import path from 'node:path';

import { defineTask } from 'taskop-core';
import { composeEnvFile, docker, file, wait } from 'taskop-operations';
import { Type } from 'typebox';

import { AppDirectory, HealthUrl, Registry, RegistryUser } from './app.constants.ts';
import { composeFile } from './compose-file.ts';
import { registryPassword } from './registry.ts';

export const loginTask = defineTask({
	name: 'login',
	description: `docker login to ${Registry}`,
	run: async (ctx) => {
		const password = await registryPassword.read(ctx);

		await docker(ctx).login({ registry: Registry, username: RegistryUser, password });
	},
});

export const filesTask = defineTask({
	name: 'files',
	description: 'compose.yml and .env of the app',
	vars: {
		tag: Type.String(),
		logLevel: Type.Union([Type.Literal('info'), Type.Literal('debug')], { default: 'info' }),
	},
	run: async (ctx, { tag, logLevel }) => {
		// first: compose.yml names it in `env_file`, and its validation reads it
		await file(ctx).content({
			path: path.join(AppDirectory, '.env'),
			content: composeEnvFile({ APP_URL: 'https://app.example.com', LOG_LEVEL: logLevel }),
			mode: '0600',
		});
		await file(ctx).content({
			path: path.join(AppDirectory, 'compose.yml'),
			content: composeFile(`${Registry}/app/web:${tag}`),
			mode: '0644',
			// a broken compose.yml never replaces the working one
			validate: async (temporaryPath) => docker(ctx).composeConfig({ projectDirectory: AppDirectory, files: [temporaryPath] }),
		});
	},
});

export const upTask = defineTask({
	name: 'up',
	description: 'docker compose up, then the app answers on its health URL',
	dependsOn: [loginTask, filesTask],
	run: async (ctx) => {
		// `missing`: a tag is never pushed twice, so an image already on the host is the right one
		await docker(ctx).compose({ projectDirectory: AppDirectory, pull: 'missing', wait: '2m' });
		// also when nothing was recreated: the app must answer from the host, through the published port
		await wait(ctx).http({ url: HealthUrl, timeout: '30s' });
	},
});

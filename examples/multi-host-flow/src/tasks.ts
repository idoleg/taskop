import { defineTask, ensure, invoke, remote } from 'taskop-core';
import { file, systemd, wait } from 'taskop-operations';
import { readFile } from 'taskop-shell';
import { Type } from 'typebox';

import { ReleaseEnvPath, SchemaVersionPath } from './app.constants.ts';
import { releaseEnv } from './release-env.ts';

//// db

export const migrateTask = defineTask({
	name: 'migrate',
	description: 'The database schema of the release',
	vars: { appVersion: Type.String() },
	run: async (ctx, { appVersion }) => {
		await ensure(ctx, {
			name: `schema ${appVersion}`,
			check: async () => (await invoke(ctx, readFile, SchemaVersionPath))?.trim() === appVersion,
			apply: async () => {
				// the app's own migration command; it writes the schema version when it is done
				await remote(ctx)`/srv/app/bin/migrate --to ${appVersion}`;
			},
		});
	},
});

//// web

export const releaseTask = defineTask({
	name: 'release',
	description: 'The release of the app; it restarts when the release changed',
	dependsOn: [migrateTask],
	vars: {
		appVersion: Type.String(),
		appPort: Type.Number(),
		dbHost: Type.String(),
	},
	run: async (ctx, vars) => {
		const result = await file(ctx).content({ path: ReleaseEnvPath, content: releaseEnv(vars), mode: '0640' });

		if (result.changed) {
			await systemd(ctx).restart('app');
		}
	},
});

export const healthTask = defineTask({
	name: 'health',
	description: 'The app answers on its health URL',
	vars: { appPort: Type.Number() },
	run: async (ctx, { appPort }) => {
		await wait(ctx).http({ url: `http://127.0.0.1:${appPort}/health`, timeout: '60s' });
	},
});

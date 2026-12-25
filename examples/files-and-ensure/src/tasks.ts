import path from 'node:path';

import { defer, defineTask, localPath } from 'taskop-core';
import { file } from 'taskop-operations';
import { Type } from 'typebox';

import { appConfig } from './app-config.ts';
import { appPaths } from './app-paths.ts';
import { restartApp } from './restart-app.ts';
import { symlink } from './symlink.ts';

//// Directories

export const layoutTask = defineTask({
	name: 'layout',
	description: 'The directories of the app',
	vars: { root: Type.String() },
	run: async (ctx, { root }) => {
		const paths = appPaths(ctx, root);

		await file(ctx).directory({ path: paths.releases, mode: '0755' });
		await file(ctx).directory({ path: path.dirname(paths.restartFile), mode: '0755' });
	},
});

//// A file of our own, from a template

export const configTask = defineTask({
	name: 'config',
	description: 'The config of the app, rendered from a template',
	dependsOn: [layoutTask],
	vars: {
		root: Type.String(),
		port: Type.Number({ default: 8080 }),
	},
	run: async (ctx, { root, port }) => {
		const paths = appPaths(ctx, root);
		const result = await file(ctx).content({
			path: paths.config,
			content: appConfig({ domain: 'app.example.com', port }),
			mode: '0644',
		});

		// `changed` only: in check mode the result is `would-change`, and nothing is restarted for it
		if (result.changed) {
			defer(ctx, restartApp, paths.restartFile);
		}
	},
});

//// Lines and blocks in a file someone else owns

export const hostsTask = defineTask({
	name: 'hosts',
	description: 'Names the app needs, added to the system hosts file',
	vars: { root: Type.String() },
	run: async (ctx, { root }) => {
		const { hosts } = appPaths(ctx, root);

		await file(ctx).line({ path: hosts, match: /\sapp\.example\.com$/, line: '127.0.0.1\tapp.example.com' });
		await file(ctx).block({ path: hosts, name: 'internal', content: '10.0.0.5\tdb.internal\n10.0.0.6\tcache.internal' });
	},
});

//// A directory tree and an operation of our own

export const releaseTask = defineTask({
	name: 'release',
	description: 'The site uploaded as a release, and `current` pointed at it',
	dependsOn: [layoutTask],
	vars: {
		root: Type.String(),
		version: Type.String({ default: '1.0.0' }),
	},
	run: async (ctx, { root, version }) => {
		const paths = appPaths(ctx, root);
		const releaseDirectory = path.join(paths.releases, version);
		const release = await file(ctx).tree({
			localDirectory: localPath(ctx, 'site'),
			remoteDirectory: releaseDirectory,
			files: [{ path: 'version.txt', content: `${version}\n` }],
			manifest: path.join(releaseDirectory, '.taskop-manifest.json'),
		});
		const link = await symlink(ctx).points({ path: paths.current, target: `releases/${version}` });

		if (release.changed || link.changed) {
			defer(ctx, restartApp, paths.restartFile);
		}
	},
});

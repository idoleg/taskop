import path from 'node:path';

import { localPath } from 'taskop-core';
import type { AnyContext } from 'taskop-core';

export interface AppPaths {
	readonly hosts: string;
	readonly config: string;
	readonly releases: string;
	readonly current: string;
	readonly restartFile: string;
}

/** Where the app lives under `root`: the sandbox of the example, or `/` on a real server. */
export const appPaths = (ctx: AnyContext, root: string): AppPaths => {
	// `localPath` fits only because the sandbox is on this machine; on a server, give an absolute `root`
	const base = localPath(ctx, root);
	const app = path.join(base, 'srv/app');

	return {
		hosts: path.join(base, 'etc/hosts'),
		config: path.join(base, 'etc/app.conf'),
		releases: path.join(app, 'releases'),
		current: path.join(app, 'current'),
		restartFile: path.join(app, 'tmp/restart.txt'),
	};
};

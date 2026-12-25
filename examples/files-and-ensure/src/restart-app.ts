import { defineDeferredAction, remote } from 'taskop-core';

/** Restarts the app once at the end of the run, however many tasks asked; the payload is its restart file. */
export const restartApp = defineDeferredAction<string>({
	name: 'restart-app',
	run: async (ctx, restartFiles) => {
		// touching tmp/restart.txt is how Passenger-style app servers are told to restart
		await remote(ctx)`touch -- ${[...new Set(restartFiles)]}`;
	},
});

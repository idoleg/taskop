import type { Host } from '../define/index.ts';

export const LocalHostName = 'local';

/**
 * The machine running `taskop`: commands go to local processes, without ssh. Not in `allHosts` and groups and not in
 * `defineConfig({ hosts })`: a task runs here only when `localHost` is in its `hosts` or in the ones of its module.
 * Not made by `defineHost`: it has no ssh, `localhost` is only what `ctx.host.connection` shows.
 */
export const localHost: Host = {
	kind: 'host',
	name: LocalHostName,
	description: 'the machine running taskop',
	connection: { host: 'localhost' },
	vars: {},
};

export const isLocalHost = (host: Host): boolean => host === localHost;

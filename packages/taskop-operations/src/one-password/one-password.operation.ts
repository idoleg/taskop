import { createLocalOnePassword } from './local/local.mode.ts';
import type { LocalOnePassword, OnePasswordLocalOptions } from './local/local.types.ts';
import { createRemoteOnePassword } from './remote/remote.mode.ts';
import type { OnePasswordRemoteOptions, RemoteOnePassword } from './remote/remote.types.ts';

/**
 * A secret source of 1Password. `local` reads with `op` on the machine running `taskop`: the keys and templates declared
 * in the config are preloaded and checked at once. `remote` resolves them on the host (Connect or a service account):
 * the values never leave it. Put the source into `preflight` to check them before the first task.
 * @example
 * export const secrets = createOnePassword({ name: 'op', mode: 'local' });
 * export const databaseUrl = secrets.key('op://Deploy/app/DATABASE_URL');
 *
 * export const hostSecrets = createOnePassword({
 * 	name: 'host-op',
 * 	mode: 'remote',
 * 	connect: () => ({ url: 'http://op-connect.example.com:8080', tokenFile: '/etc/taskop/op-connect-token' }),
 * });
 */
export function createOnePassword(options: OnePasswordLocalOptions): LocalOnePassword;
export function createOnePassword(options: OnePasswordRemoteOptions): RemoteOnePassword;
// Overloads by `mode`, not a conditional return type: a remote key has no `read`, a local one doesn't fit `env`.
export function createOnePassword(options: OnePasswordLocalOptions | OnePasswordRemoteOptions): LocalOnePassword | RemoteOnePassword {
	return options.mode === 'local' ? createLocalOnePassword(options) : createRemoteOnePassword(options);
}

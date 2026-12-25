import { ask, defineTask, ensure, invoke, local, maskSecret } from 'taskop-core';
import { file } from 'taskop-operations';
import { pathExists } from 'taskop-shell';

const HtpasswdPath = '/etc/nginx/app.htpasswd';
const AdminUser = 'admin';

export const basicAuthTask = defineTask({
	name: 'basic-auth',
	description: 'The password file nginx checks for app.example.com, hashed on this machine',
	run: async (ctx) => {
		await ensure(ctx, {
			name: `htpasswd ${HtpasswdPath}`,
			// a fresh salt gives a new hash on every run: the file is written once, remove it to set a new password
			check: async () => invoke(ctx, pathExists, HtpasswdPath),
			apply: async () => {
				const password = await ask(ctx).password({
					message: `A password for ${AdminUser} on app.example.com`,
					nonInteractiveHint: 'Run it in a terminal: the password is asked, never passed as a var',
				});
				// on this machine: the password goes in through stdin, the hash comes back only in the result;
				// APR1 because the LibreSSL `openssl` of macOS has no `-6`, and nginx reads both
				const { stdout } = await local(ctx, {
					readOnly: true,
					input: `${password}\n`,
					secretStdout: true,
				})`openssl passwd -apr1 -stdin`;
				const hash = maskSecret(ctx, stdout.trim());

				await file(ctx).content({
					path: HtpasswdPath,
					content: `${AdminUser}:${hash}\n`,
					mode: '0640',
					owner: 'root:www-data',
				});
			},
		});
	},
});

import { connection, defer, defineTask, invoke, log, reboot, remote } from 'taskop-core';
import { apt, file, hostname, timezone, ufw, user } from 'taskop-operations';
import { dpkgQueryInstalled } from 'taskop-shell';
import { Type } from 'typebox';

import { DeployUser, SshdDropInPath, SshdHardening, Sudoers, SudoersPath } from './baseline.constants.ts';
import { restartSsh } from './restart-ssh.ts';

//// Packages

export const packagesTask = defineTask({
	name: 'packages',
	description: 'Upgraded packages, sudo and ufw',
	run: async (ctx) => {
		// `full`: a new kernel is a new package, which a plain upgrade holds back
		await apt(ctx).upgrade({ full: true });
		// a minimal Debian has neither sudo nor visudo
		await apt(ctx).packages(['sudo', 'ufw']);
	},
});

//// Identity

export const identityTask = defineTask({
	name: 'identity',
	description: 'Hostname and time zone',
	vars: { timezone: Type.String({ default: 'Etc/UTC' }) },
	run: async (ctx, vars) => {
		await hostname(ctx).set(ctx.host.name);
		// without it, sudo warns "unable to resolve host" after the rename
		await file(ctx).line({ path: '/etc/hosts', match: /^127\.0\.1\.1\s/, line: `127.0.1.1\t${ctx.host.name}` });
		await timezone(ctx).set(vars.timezone);
	},
});

//// The deploy user

export const deployUserTask = defineTask({
	name: 'deploy-user',
	description: 'The deploy user: ssh keys and sudo without a password',
	dependsOn: [packagesTask],
	vars: { authorizedKeys: Type.Array(Type.String(), { minItems: 1 }) },
	run: async (ctx, { authorizedKeys }) => {
		await user(ctx).ensure({ name: DeployUser, groups: ['sudo'], shell: '/bin/bash', authorizedKeys });
		await file(ctx).content({
			path: SudoersPath,
			content: Sudoers,
			mode: '0440',
			owner: 'root:root',
			// sudo skips files with a dot in sudoers.d, so the temporary `.deploy.taskop-…` is never read before this
			validate: async (temporaryPath) => remote(ctx, { readOnly: true })`visudo -cf ${temporaryPath}`,
		});
		// in a `--bootstrap` run: the rest goes over the deploy user, which proves it can log in before sshd shuts root out
		await connection(ctx).useRegular();
	},
});

//// Firewall

export const firewallTask = defineTask({
	name: 'firewall',
	description: 'ufw: ssh, http and https only',
	dependsOn: [packagesTask],
	dangerous: 'enables the firewall: a wrong rule cuts off ssh',
	run: async (ctx) => {
		// `--check` of a fresh server: `packages` hasn't installed ufw, and its commands would fail with "not found"
		if (ctx.mode.check && (await invoke(ctx, dpkgQueryInstalled, ['ufw'])).length === 0) {
			log(ctx).warn('ufw is not installed yet: the firewall is checked after `baseline:packages` has run');

			return;
		}

		// the port taskop itself connects through: without a rule for it, enabling ufw locks you out
		const sshPort = ctx.host.connection.port;

		// the rules first: enabling ufw without the ssh rule would drop this very connection
		await ufw(ctx).rules({
			rules: [{ port: sshPort, proto: 'tcp' }, { port: 80, proto: 'tcp' }, { port: 443, proto: 'tcp' }],
			defaults: { incoming: 'deny', outgoing: 'allow' },
		});
		await ufw(ctx).enable();
	},
});

//// sshd

export const sshdTask = defineTask({
	name: 'sshd',
	description: 'sshd: keys only, no root login',
	dependsOn: [deployUserTask],
	dangerous: 'changes how ssh logs in: root and passwords stop working',
	run: async (ctx) => {
		const result = await file(ctx).content({
			path: SshdDropInPath,
			content: SshdHardening,
			mode: '0644',
			owner: 'root:root',
			// the drop-in on its own, before it replaces anything
			validate: async (temporaryPath) => remote(ctx, { readOnly: true })`sshd -t -f ${temporaryPath}`,
		});

		if (result.changed) {
			// then the whole config: a failure here fails the host before `reboot` boots into it
			await remote(ctx, { readOnly: true })`sshd -t`;
			defer(ctx, restartSsh);
		}
	},
});

//// Reboot

export const rebootTask = defineTask({
	name: 'reboot',
	description: 'A reboot, only when the upgrade needs one',
	dependsOn: [packagesTask],
	run: async (ctx) => {
		await reboot(ctx).ifRequired();
	},
});

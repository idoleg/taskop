import { defineDeferredAction, remote } from 'taskop-core';
import { systemd } from 'taskop-operations';

/** Restarts sshd once at the end of the host's tasks, after `sshd -t` accepted the whole config. */
export const restartSsh = defineDeferredAction({
	name: 'restart-ssh',
	run: async (ctx) => {
		// a config sshd can't read would stop it for good at the restart; `sshd -t` fails first, and the old one keeps running
		await remote(ctx, { readOnly: true })`sshd -t`;
		await systemd(ctx).restart('ssh');
	},
});

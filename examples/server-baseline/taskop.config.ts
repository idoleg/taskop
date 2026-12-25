import { defineConfig, defineHost, defineModule } from 'taskop-core';

import { deployUserTask, firewallTask, identityTask, packagesTask, rebootTask, sshdTask } from './src/tasks.ts';

const web1 = defineHost({
	name: 'web1',
	// put your new server here: `--bootstrap` logs in as root the first time, every later run as deploy
	connection: { host: '203.0.113.10', user: 'deploy', become: true },
	bootstrapConnection: { user: 'root', become: false },
});

export default defineConfig({
	hosts: [web1],
	vars: {
		// fake data: replace with your own public key; after `baseline:sshd` these keys are the only way in
		authorizedKeys: ['ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIFAKEFAKEFAKEFAKEFAKEFAKEFAKE you@example.com'],
	},
	modules: [
		defineModule({
			name: 'baseline',
			description: 'The basic setup of a new server',
			hosts: web1,
			// the order matters: the deploy user works before sshd shuts root out, the reboot comes last
			tasks: [packagesTask, identityTask, deployUserTask, firewallTask, sshdTask, rebootTask],
		}),
	],
});

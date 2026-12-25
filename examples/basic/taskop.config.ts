import { defineConfig, defineHost, defineModule, defineTask, invoke, localHost, log, remote } from 'taskop-core';
import { uname } from 'taskop-shell';

// A server over SSH: registered, so `taskop list` shows it and `--hosts web1` can name it, but no task runs there
// until it is added to the hosts of the module below. Commands go through the system `ssh`, so `~/.ssh/config` applies.
const web1 = defineHost({
	name: 'web1',
	// put your server here: its address and SSH user; keys come from ssh-agent and ~/.ssh/config
	connection: { host: '203.0.113.10', user: 'deploy' },
});

// Both tasks only read: they run the same way with and without `--check`.
const kernelTask = defineTask({
	name: 'kernel',
	description: 'The kernel and the architecture of the host',
	run: async (ctx) => {
		// a catalog command of taskop-shell: built, run and parsed by `invoke`
		const { kernelRelease, machine } = await invoke(ctx, uname);

		log(ctx).info(`kernel ${kernelRelease} on ${machine}`);
	},
});

const uptimeTask = defineTask({
	name: 'uptime',
	description: 'How long the host has been up',
	run: async (ctx) => {
		// `readOnly`: the command changes nothing, so check mode runs it too
		const { stdout } = await remote(ctx, { readOnly: true })`uptime`;

		log(ctx).info(stdout.trim());
	},
});

export default defineConfig({
	hosts: [web1],
	// `localHost` is the machine running taskop; make it `[localHost, web1]` to run the tasks on the server as well
	modules: [defineModule({ name: 'system', hosts: localHost, tasks: [kernelTask, uptimeTask] })],
});

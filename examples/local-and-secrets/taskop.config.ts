import { defineConfig, defineHost, defineModule, localHost } from 'taskop-core';

import { basicAuthTask } from './src/basic-auth.ts';
import { environmentTask } from './src/environment.ts';
import { keysTask } from './src/keys.ts';

const web1 = defineHost({
	name: 'web1',
	// put your server here; `become` runs the commands through `sudo -n`, to write into /etc/nginx
	connection: { host: '203.0.113.10', user: 'deploy', become: true },
});

export default defineConfig({
	hosts: [web1],
	modules: [
		// the machine running taskop: no ssh, nothing to set up
		defineModule({ name: 'local', hosts: localHost, tasks: [keysTask, environmentTask] }),
		defineModule({ name: 'web', hosts: web1, tasks: [basicAuthTask] }),
	],
});

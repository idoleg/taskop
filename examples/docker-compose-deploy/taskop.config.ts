import { defineConfig, defineHost, defineModule } from 'taskop-core';

import { registrySecrets } from './src/registry.ts';
import { filesTask, loginTask, upTask } from './src/tasks.ts';

const web1 = defineHost({
	name: 'web1',
	// put your server here; deploy is in the docker group and owns /srv/app
	connection: { host: '203.0.113.10', user: 'deploy' },
});

export default defineConfig({
	hosts: [web1],
	vars: {
		// the release to run; `--var tag=…` deploys another one, the previous one included
		tag: '1.4.2',
	},
	modules: [
		defineModule({
			name: 'app',
			description: 'The web app from the registry, run by docker compose',
			hosts: web1,
			tasks: [loginTask, filesTask, upTask],
			// REGISTRY_PASSWORD is checked before anything on the host is touched
			preflight: [registrySecrets],
		}),
	],
});

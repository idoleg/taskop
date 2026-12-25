import { defineConfig, defineModule, localHost } from 'taskop-core';

import { configTask, hostsTask, layoutTask, releaseTask } from './src/tasks.ts';

export default defineConfig({
	hosts: [],
	// config vars sit above the defaults of the tasks' schemas; host vars and `--var` override them
	vars: {
		// relative to this file; on a server the same tasks would take `/`
		root: 'sandbox',
	},
	modules: [
		defineModule({
			name: 'app',
			description: 'A small app laid out under the sandbox, the way it would be on a server',
			hosts: localHost,
			tasks: [layoutTask, configTask, hostsTask, releaseTask],
		}),
	],
});

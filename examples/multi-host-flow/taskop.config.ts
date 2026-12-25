import { defineConfig, defineFlow, defineGroup, defineHost, defineModule } from 'taskop-core';

import { diskSpaceCheck, systemCheck } from './src/checks.ts';
import { healthTask, migrateTask, releaseTask } from './src/tasks.ts';

const DbAddress = '203.0.113.12';

// groups have no vars of their own: the web hosts share this object instead
const webVars = { appPort: 8080 };

// put your servers here
const db1 = defineHost({
	name: 'db1',
	connection: { host: DbAddress, user: 'deploy', become: true },
	// the database grows: more free space before anything runs
	vars: { minFreePercent: 25 },
});
const web1 = defineHost({
	name: 'web1',
	connection: { host: '203.0.113.10', user: 'deploy', become: true },
	vars: webVars,
});
const web2 = defineHost({
	name: 'web2',
	description: 'the canary',
	connection: { host: '203.0.113.11', user: 'deploy', become: true },
	// a smaller disk, and the app on another port
	vars: { ...webVars, appPort: 8081, minFreePercent: 10 },
});

const dbHosts = defineGroup({ name: 'db', hosts: [db1] });
const webHosts = defineGroup({ name: 'web', hosts: [web1, web2] });

const dbModule = defineModule({ name: 'db', description: 'The database', hosts: dbHosts, tasks: [migrateTask] });
const webModule = defineModule({ name: 'web', description: 'The app', hosts: webHosts, tasks: [releaseTask, healthTask] });

export default defineConfig({
	// the order of the hosts is the order they run in: the database first, then the web hosts one by one
	hosts: [db1, web1, web2],
	groups: [dbHosts, webHosts],
	vars: {
		appVersion: '2.3.0',
		dbHost: DbAddress,
		minFreePercent: 15,
	},
	// before any task of any plan, on every host of the plan
	preflight: [systemCheck, diskSpaceCheck],
	modules: [dbModule, webModule],
	flows: [
		defineFlow({
			name: 'deploy',
			description: 'Migrations on the database, then the app on each web host in turn',
			hosts: [dbHosts, webHosts],
			tasks: [migrateTask, releaseTask, healthTask],
		}),
	],
});

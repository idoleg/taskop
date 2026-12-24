import { describe, expect, it } from 'vitest';

import {
	allHosts,
	ConfigValidationError,
	defineConfig,
	defineFlow,
	defineHost,
	defineModule,
	defineTask,
	validateConfig,
} from '../config/index.ts';
import type { Config } from '../config/index.ts';
import type { CoreIssue } from '../shared/index.ts';

import { createPlan } from './create-plan.ts';

const forbidden = async (): Promise<void> => {
	throw new Error('createPlan must not run tasks');
};

const web1 = defineHost({ name: 'web1', connection: { host: '10.0.0.1' } });
const web2 = defineHost({ name: 'web2', connection: { host: '10.0.0.2' } });

const packages = defineTask({ name: 'packages', run: forbidden });
// without hosts: chosen with `--hosts` every time
const reboot = defineTask({ name: 'reboot', run: forbidden });
const prune = defineTask({ name: 'prune', hosts: web1, dependsOn: [packages], run: forbidden });

const base = defineModule({ name: 'base', hosts: allHosts, tasks: [packages] });

const issues = (config: Config): readonly CoreIssue[] => {
	try {
		validateConfig(config);

		return [];
	} catch (error) {
		if (error instanceof ConfigValidationError) {
			return error.issues;
		}

		throw error;
	}
};

describe('root tasks: defineConfig({ tasks })', () => {
	const config = validateConfig(defineConfig({
		hosts: [web1, web2],
		modules: [base],
		tasks: [reboot, prune],
		flows: [defineFlow({ name: 'clean', hosts: web1, tasks: [packages, prune, reboot] })],
	}));

	it('get the ids `:name` in a module without a name, before the other modules', () => {
		expect(config.tasks.map((task) => task.id)).toEqual([':reboot', ':prune', 'base:packages']);
		expect(config.modules.map(({ module, taskIds }) => [module.name, taskIds])).toEqual([
			['', [':reboot', ':prune']],
			['base', ['base:packages']],
		]);
	});

	it('are selected with `:name`; `*:name` matches them as well', () => {
		expect(createPlan(config, { selectors: [':prune'], withDeps: true, hosts: ['web1'] }).hosts)
			.toEqual([{ name: 'web1', taskIds: ['base:packages', ':prune'] }]);
		expect(createPlan(config, { selectors: ['*:reboot'], hosts: ['web2'] }).hosts).toEqual([{ name: 'web2', taskIds: [':reboot'] }]);
	});

	it('without hosts need `--hosts`, like any task without hosts', () => {
		expect(createPlan(config, { selectors: [':reboot'] }).errors)
			.toEqual([{ code: 'core.plan.unbound-tasks', params: { taskIds: [':reboot'] } }]);
	});

	it('take part in flows', () => {
		expect(createPlan(config, { selectors: ['@clean'] }).hosts).toEqual([
			{ name: 'web1', taskIds: ['base:packages', ':prune', ':reboot'] },
		]);
	});

	it('can\'t be in a module too, and are named by the rules of tasks', () => {
		expect(issues(defineConfig({ hosts: [web1], modules: [base], tasks: [packages] })))
			.toEqual([{ code: 'core.config.task-in-modules', params: { taskIds: [':packages', 'base:packages'] } }]);
		expect(issues(defineConfig({ hosts: [web1], modules: [], tasks: [defineTask({ name: 'bad name', run: forbidden })] })))
			.toEqual([{ code: 'core.config.invalid-name', params: { subject: 'root-task', name: 'bad name' } }]);
		expect(issues(defineConfig({ hosts: [web1], modules: [], tasks: [reboot, reboot] })))
			.toEqual([{ code: 'core.config.duplicate-task', params: { taskId: ':reboot' } }]);
	});
});

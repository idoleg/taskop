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
import type { Flow } from '../config/index.ts';
import type { CoreIssue } from '../shared/index.ts';

import { createPlan } from './create-plan.ts';
import type { Plan, Selection } from './plan.types.ts';
import { toRunIds } from './select-flow.ts';

const forbidden = async (): Promise<void> => {
	throw new Error('createPlan must not run tasks');
};

const web1 = defineHost({ name: 'web1', connection: { host: '10.0.0.1' } });
const edgeHost = defineHost({ name: 'edge', connection: { host: '192.168.1.10' } });

const packages = defineTask({ name: 'packages', tags: ['apt'], run: forbidden });
const sshd = defineTask({ name: 'sshd', dangerous: 'may break ssh', dependsOn: [packages], run: forbidden });
const ufw = defineTask({ name: 'ufw', hosts: web1, run: forbidden });
const firmware = defineTask({ name: 'firmware', run: forbidden });
const health = defineTask({ name: 'health', tags: ['read-only'], run: forbidden });
const reboot = defineTask({ name: 'reboot', run: forbidden });

const base = defineModule({ name: 'base', hosts: allHosts, tasks: [packages, sshd, ufw] });
const edge = defineModule({ name: 'edge', hosts: edgeHost, tasks: [firmware, health] });
const system = defineModule({ name: 'system', hosts: allHosts, tasks: [reboot] });

const setupEdge = defineFlow({
	name: 'setup-edge',
	description: 'Initial setup of a Raspberry Pi',
	hosts: edgeHost,
	tasks: [health, packages, sshd, edge, reboot, health],
});

const config = validateConfig(defineConfig({ hosts: [web1, edgeHost], modules: [system, base, edge], flows: [setupEdge] }));

const plan = (selection: Partial<Selection>): Plan => createPlan(config, { selectors: ['@setup-edge'], ...selection });

describe('toRunIds', () => {
	it('numbers the repeats of a task from the second one', () => {
		expect(toRunIds(['edge:health', 'base:sshd', 'edge:health', 'edge:health']))
			.toEqual(['edge:health', 'base:sshd', 'edge:health#2', 'edge:health#3']);
	});
});

describe('createPlan with a flow', () => {
	it('runs the tasks in the order of the flow, modules expanded, repeats with ids of their own', () => {
		const result = plan({});

		expect(result.errors).toEqual([]);
		expect(result.flow).toEqual({ name: 'setup-edge', description: 'Initial setup of a Raspberry Pi' });
		expect(result.hosts).toEqual([{
			name: 'edge',
			taskIds: ['edge:health', 'base:packages', 'base:sshd', 'edge:firmware', 'edge:health#2', 'system:reboot', 'edge:health#3'],
		}]);
		expect(result.tasks.filter((task) => task.taskId === 'edge:health').map((task) => task.id))
			.toEqual(['edge:health', 'edge:health#2', 'edge:health#3']);
	});

	it('`!` confirms every dangerous run of the flow', () => {
		const result = plan({ selectors: ['@setup-edge!'] });

		expect(result.tasks.filter((task) => task.confirmed).map((task) => task.id)).toEqual(['base:sshd']);
	});

	it('tags and --start-at work on single runs', () => {
		expect(plan({ skipTags: ['read-only'] }).hosts[0].taskIds)
			.toEqual(['base:packages', 'base:sshd', 'edge:firmware', 'system:reboot']);
		expect(plan({ startAt: 'system:reboot' }).hosts[0].taskIds).toEqual(['system:reboot', 'edge:health#3']);
	});

	it('--hosts outside the flow is an error', () => {
		expect(plan({ hosts: ['web1'] }).errors).toEqual([
			{
				code: 'core.plan.flow-outside-hosts',
				params: { flow: '@setup-edge', hostNames: ['edge'], selected: ['web1'] },
			},
		]);
	});

	it('a flow is the only selector; an unknown one names the known flows', () => {
		expect(plan({ selectors: ['@setup-edge', 'base'] }).errors[0])
			.toEqual({ code: 'core.plan.flow-not-alone', params: { selectors: ['@setup-edge', 'base'] } });
		expect(plan({ selectors: ['@setup-web'] }).errors[0])
			.toEqual({ code: 'core.plan.unknown-flow', params: { flow: '@setup-web', flows: ['@setup-edge'] } });
	});
});

describe('validateConfig with flows', () => {
	const issues = (flow: Flow): readonly CoreIssue[] => {
		try {
			validateConfig(defineConfig({ hosts: [web1, edgeHost], modules: [system, base, edge], flows: [flow] }));

			return [];
		} catch (error) {
			if (error instanceof ConfigValidationError) {
				return error.issues;
			}

			throw error;
		}
	};

	it('a task the flow can\'t run on any of its hosts', () => {
		expect(issues(defineFlow({ name: 'edge', hosts: edgeHost, tasks: [ufw] })))
			.toEqual([{
				code: 'core.config.flow-task-hosts',
				params: { flow: 'edge', taskId: 'base:ufw', taskHostNames: ['web1'], hostNames: ['edge'] },
			}]);
	});

	it('a dependency after the task', () => {
		expect(issues(defineFlow({ name: 'edge', hosts: edgeHost, tasks: [sshd, packages] })))
			.toEqual([{ code: 'core.config.flow-order', params: { flow: 'edge', taskId: 'base:sshd', missing: ['base:packages'] } }]);
	});

	it('a task or a module outside the config, an empty flow', () => {
		const stray = defineTask({ name: 'stray', run: forbidden });
		const strayModule = defineModule({ name: 'stray', tasks: [] });

		expect(issues(defineFlow({ name: 'edge', hosts: edgeHost, tasks: [stray, strayModule] }))).toEqual([
			{ code: 'core.config.flow-unknown-task', params: { flow: 'edge', task: 'stray' } },
			{ code: 'core.config.flow-unknown-module', params: { flow: 'edge', module: 'stray' } },
		]);
		expect(issues(defineFlow({ name: 'edge', hosts: edgeHost, tasks: [] })))
			.toEqual([{ code: 'core.config.empty-flow', params: { flow: 'edge' } }]);
	});
});

describe('a flow over hosts with tasks of their own', () => {
	const setupAll = defineFlow({ name: 'setup-all', hosts: allHosts, tasks: [packages, ufw, firmware, reboot] });
	const mixed = validateConfig(defineConfig({ hosts: [web1, edgeHost], modules: [system, base, edge], flows: [setupAll] }));

	it('every host runs only the tasks allowed on it, in the order of the flow', () => {
		const result = createPlan(mixed, { selectors: ['@setup-all'] });

		expect(result.errors).toEqual([]);
		expect(result.hosts).toEqual([
			{ name: 'web1', taskIds: ['base:packages', 'base:ufw', 'system:reboot'] },
			{ name: 'edge', taskIds: ['base:packages', 'edge:firmware', 'system:reboot'] },
		]);
	});

	it('`--hosts`: a task of none of the selected hosts is not in the plan', () => {
		const result = createPlan(mixed, { selectors: ['@setup-all'], hosts: ['edge'] });

		expect(result.hosts).toEqual([{ name: 'edge', taskIds: ['base:packages', 'edge:firmware', 'system:reboot'] }]);
		expect(result.tasks.map((task) => task.id)).not.toContain('base:ufw');
	});
});

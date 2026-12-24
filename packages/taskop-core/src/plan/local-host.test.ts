import { describe, expect, it } from 'vitest';

import {
	allHosts,
	chooseFrom,
	ConfigValidationError,
	defineCheck,
	defineConfig,
	defineFlow,
	defineGroup,
	defineHost,
	defineModule,
	defineTask,
	localHost,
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

const keys = defineTask({ name: 'keys', hosts: [localHost], run: forbidden });
const mixed = defineTask({ name: 'mixed', hosts: [localHost, web1], run: forbidden });
const chosen = defineTask({ name: 'chosen', hosts: chooseFrom([localHost, web2]), run: forbidden });
// without hosts: `--hosts` every time, never `local`
const reboot = defineTask({ name: 'reboot', run: forbidden });
const packages = defineTask({ name: 'packages', run: forbidden });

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

describe('localHost', () => {
	const config = validateConfig(defineConfig({
		hosts: [web1, web2],
		modules: [base],
		tasks: [keys, mixed, chosen, reboot],
	}));

	it('is registered after the hosts of the config, only by a config that uses it', () => {
		expect(config.hosts.map((host) => host.name)).toEqual(['web1', 'web2', 'local']);
		expect(validateConfig(defineConfig({ hosts: [web1], modules: [base] })).hosts.map((host) => host.name)).toEqual(['web1']);
	});

	it('is not in `all`', () => {
		expect(config.groups.find((group) => group.name === 'all')?.hostNames).toEqual(['web1', 'web2']);
		expect(createPlan(config, { selectors: ['base'], hosts: ['all'] }).hosts.map((host) => host.name)).toEqual(['web1', 'web2']);
	});

	it('runs a task that names it, without `--hosts`', () => {
		const plan = createPlan(config, { selectors: [':keys'] });

		expect(plan.errors).toEqual([]);
		expect(plan.hosts).toEqual([{ name: 'local', taskIds: [':keys'] }]);
	});

	it('mixed hosts: local and a server', () => {
		expect(createPlan(config, { selectors: [':mixed'] }).hosts.map((host) => host.name)).toEqual(['web1', 'local']);
		expect(createPlan(config, { selectors: [':chosen'], hosts: ['local'] }).hosts.map((host) => host.name)).toEqual(['local']);
	});

	it('`--hosts local` for a task without it is an error of the plan', () => {
		expect(createPlan(config, { selectors: [':reboot'], hosts: ['local'] }).errors).toEqual([
			{ code: 'core.plan.not-local', params: { taskIds: [':reboot'] } },
		]);
		expect(createPlan(config, { selectors: ['base'], hosts: ['local', 'web1'] }).errors).toEqual([
			{ code: 'core.plan.not-local', params: { taskIds: ['base:packages'] } },
		]);
	});

	it('`--hosts local` in a config without it', () => {
		const plain = validateConfig(defineConfig({ hosts: [web1], modules: [base] }));

		expect(createPlan(plain, { selectors: ['base'], hosts: ['local'] }).errors)
			.toContainEqual({ code: 'core.plan.local-host-unused', params: {} });
	});

	it('a task without hosts in a flow of local does not go to it', () => {
		const flowConfig = validateConfig(defineConfig({
			hosts: [web1],
			modules: [],
			tasks: [keys, reboot],
			flows: [defineFlow({ name: 'prepare', hosts: [localHost, web1], tasks: [keys, reboot] })],
		}));
		const plan = createPlan(flowConfig, { selectors: ['@prepare'] });

		expect(plan.hosts).toEqual([
			{ name: 'web1', taskIds: [':reboot'] },
			{ name: 'local', taskIds: [':keys'] },
		]);
	});

	it('preflight host checks skip it unless they name it', () => {
		const everywhere = defineCheck({ name: 'everywhere', host: forbidden });
		const named = defineCheck({ name: 'named', hosts: [localHost], host: forbidden });
		const checked = validateConfig(defineConfig({ hosts: [web1], modules: [], tasks: [mixed], preflight: [everywhere, named] }));

		expect(createPlan(checked, { selectors: [':mixed'] }).preflight).toEqual([
			{ name: 'everywhere', runsOnce: false, hostNames: ['web1'] },
			{ name: 'named', runsOnce: false, hostNames: ['local'] },
		]);
	});

	it('is not listed in `hosts` or groups, and its name is reserved', () => {
		expect(issues(defineConfig({ hosts: [web1, localHost], modules: [] })))
			.toContainEqual({ code: 'core.config.local-host-in-hosts', params: {} });
		expect(issues(defineConfig({ hosts: [web1], groups: [defineGroup({ name: 'laptops', hosts: [localHost] })], modules: [] })))
			.toContainEqual({ code: 'core.config.local-host-in-group', params: { group: 'laptops' } });
		expect(issues(defineConfig({ hosts: [defineHost({ name: 'local', connection: { host: '10.0.0.3' } })], modules: [] })))
			.toEqual([{ code: 'core.config.reserved-name', params: { kind: 'host', name: 'local' } }]);
	});
});

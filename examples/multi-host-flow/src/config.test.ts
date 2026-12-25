import { createPlan, validateConfig } from 'taskop-core';
import type { Plan, Selection } from 'taskop-core';
import { describe, expect, it } from 'vitest';

import config from '../taskop.config.ts';

const plan = (selection: Selection): Plan => createPlan(validateConfig(config), selection);

const hostsAndTasks = ({ hosts }: Plan): [string, readonly string[]][] => hosts.map(({ name, taskIds }) => [name, taskIds]);

describe('the deploy flow', () => {
	it('runs the database first, then each web host in turn', () => {
		expect(hostsAndTasks(plan({ selectors: ['@deploy'] }))).toEqual([
			['db1', ['db:migrate']],
			['web1', ['web:release', 'web:health']],
			['web2', ['web:release', 'web:health']],
		]);
	});

	it('--hosts narrows it to the canary and the database', () => {
		expect(hostsAndTasks(plan({ selectors: ['@deploy'], hosts: ['db', 'web2'] }))).toEqual([
			['db1', ['db:migrate']],
			['web2', ['web:release', 'web:health']],
		]);
	});

	it('checks every host of the plan before any task', () => {
		expect(plan({ selectors: ['@deploy'] }).preflight).toMatchObject([
			{ name: 'system', hostNames: ['db1', 'web1', 'web2'] },
			{ name: 'disk-space', hostNames: ['db1', 'web1', 'web2'] },
		]);
	});
});

describe('selecting by group', () => {
	it('a module on a group, narrowed by a host', () => {
		expect(hostsAndTasks(plan({ selectors: ['web'], hosts: ['web1'] }))).toEqual([['web1', ['web:release', 'web:health']]]);
	});

	it('`all` keeps a task to the hosts it is allowed on', () => {
		expect(hostsAndTasks(plan({ selectors: ['web:health'], hosts: ['all'] }))).toEqual([
			['web1', ['web:health']],
			['web2', ['web:health']],
		]);
	});

	it('a module whose dependency is not selected runs without it, with a warning', () => {
		const result = plan({ selectors: ['web:release'] });

		expect(hostsAndTasks(result)).toEqual([['web1', ['web:release']], ['web2', ['web:release']]]);
		expect(result.warnings).toMatchObject([{ code: 'core.plan.missing-dependencies' }]);
	});

	it('--with-deps adds the dependency on its own hosts', () => {
		expect(hostsAndTasks(plan({ selectors: ['web:release'], withDeps: true }))).toEqual([
			['db1', ['db:migrate']],
			['web1', ['web:release']],
			['web2', ['web:release']],
		]);
	});
});

describe('vars', () => {
	// the plan is serializable data: values are shown as text
	it('each web host has its own port', () => {
		const appPorts = plan({ selectors: ['@deploy'] }).vars.filter(({ key }) => key === 'appPort');

		expect(appPorts).toMatchObject([
			{ level: 'host', owner: 'web1', value: '8080' },
			{ level: 'host', owner: 'web2', value: '8081' },
		]);
	});

	it('a host var is stronger than the config one', () => {
		const limits = plan({ selectors: ['@deploy'] }).vars.filter(({ key }) => key === 'minFreePercent');

		expect(limits).toMatchObject([
			{ level: 'config', value: '15' },
			{ level: 'host', owner: 'db1', value: '25' },
			{ level: 'host', owner: 'web2', value: '10' },
		]);
	});
});

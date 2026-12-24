import type { Plan } from 'taskop-core/client';
import { TestRunMode } from 'taskop-core/testing';
import { describe, expect, it } from 'vitest';

import { createConsoleTheme } from '../../../../format/index.ts';

import { formatPlan } from './format-plan.ts';

const plan: Plan = {
	selection: { selectors: ['postgres:backup'] },
	tasks: [{ id: 'postgres:backup', taskId: 'postgres:backup', moduleName: 'postgres', name: 'backup', tags: [] }],
	hosts: [{ name: 'edge', taskIds: ['postgres:backup'] }],
	preflight: [],
	vars: [
		{ key: 'dumpsDirectory', level: 'config', kind: 'value', value: 'local/backups' },
		{ key: 'dumpsDirectory', level: 'cli', kind: 'value', value: '/Volumes/backup' },
		{ key: 'database', level: 'default', owner: 'postgres:backup', kind: 'unset' },
		{ key: 'databaseUrl', level: 'host', owner: 'edge', kind: 'function' },
		{ key: 'stacks', level: 'host', owner: 'edge', kind: 'value', value: `["${'a'.repeat(80)}"]` },
	],
	warnings: [],
	errors: [],
};

describe('formatPlan', () => {
	it('shows every var of the plan with its level, before anything runs', () => {
		const lines = formatPlan(plan, TestRunMode, createConsoleTheme({ colors: false, slowThresholdMs: 10_000 }));

		expect(lines.slice(2, 9).map((line) => line.trimEnd())).toEqual([
			'',
			'  vars:',
			'    dumpsDirectory  local/backups                                                 config',
			'    dumpsDirectory  /Volumes/backup                                               --var',
			'    database        not set                                                       default postgres:backup',
			'    databaseUrl     computed at run time                                          host edge',
			`    stacks          ["${'a'.repeat(57)}…  host edge`,
		]);
	});

	it('dims and strikes out what `--var` replaces', () => {
		const lines = formatPlan(plan, TestRunMode, createConsoleTheme({ colors: true, slowThresholdMs: 10_000 }));

		expect(lines[4]).toContain('\u001B[9m');
		expect(lines[5]).not.toContain('\u001B[9m');
	});

	it('dangerous tasks right after the hosts, then preflight; vars apart from them', () => {
		const dangerousPlan: Plan = {
			...plan,
			tasks: [{ ...plan.tasks[0], dangerous: 'deletes dumps', confirmed: true }],
			preflight: [{ name: 'client-op', runsOnce: true, hostNames: [] }],
			vars: plan.vars.slice(0, 1),
		};
		const lines = formatPlan(dangerousPlan, TestRunMode, createConsoleTheme({ colors: false, slowThresholdMs: 10_000 }));

		expect(lines.slice(1, 6).map((line) => line.trimEnd())).toEqual([
			'  [edge] postgres:backup!',
			'  ! postgres:backup — deletes dumps (confirmed with `!`)',
			'  preflight: client-op',
			'',
			'  vars:',
		]);
	});

	it('no preflight line with --skip-preflight', () => {
		const checkedPlan: Plan = { ...plan, preflight: [{ name: 'client-op', runsOnce: true, hostNames: [] }] };
		const lines = formatPlan(
			checkedPlan,
			{ ...TestRunMode, skipPreflight: true },
			createConsoleTheme({ colors: false, slowThresholdMs: 10_000 }),
		);

		expect(lines[0]).toContain('--skip-preflight');
		expect(lines.some((line) => line.includes('preflight:'))).toBe(false);
	});
});

import { Type } from 'typebox';
import { describe, expect, it } from 'vitest';

import {
	allHosts,
	chooseFrom,
	defineCheck,
	defineConfig,
	defineFlow,
	defineGroup,
	defineHost,
	defineModule,
	defineTask,
	validateConfig,
} from '../config/index.ts';
import type { ValidatedConfig } from '../config/index.ts';

import { createPlan } from './create-plan.ts';
import type { Plan, Selection } from './plan.types.ts';

// Task code must never run while planning.
const forbidden = async (): Promise<void> => {
	throw new Error('createPlan must not run tasks');
};

const web1 = defineHost({ name: 'web1', connection: { host: '10.0.0.1' } });
const web2 = defineHost({ name: 'web2', connection: { host: '10.0.0.2' } });
const publicHosts = defineGroup({ name: 'public', hosts: [web1] });

const packages = defineTask({ name: 'packages', tags: ['apt'], run: forbidden });
const sshd = defineTask({ name: 'sshd', tags: ['security'], dangerous: 'may break ssh', dependsOn: [packages], run: forbidden });
const ufw = defineTask({ name: 'ufw', tags: ['security', 'slow'], run: forbidden });
// declared before its dependency: the topological order must still put `packages` first
const install = defineTask({ name: 'install', dependsOn: [packages], run: forbidden });
const reboot = defineTask({ name: 'reboot', run: forbidden });
const prune = defineTask({ name: 'prune', run: forbidden });
const web2Only = defineTask({ name: 'web2-only', hosts: web2, run: forbidden });

const config: ValidatedConfig = validateConfig(defineConfig({
	hosts: [web1, web2],
	groups: [publicHosts],
	modules: [
		defineModule({ name: 'docker', hosts: allHosts, tasks: [install] }),
		defineModule({ name: 'base', description: 'Base setup', hosts: allHosts, tasks: [packages, sshd, ufw] }),
		defineModule({ name: 'maintenance', tasks: [reboot, prune] }),
		defineModule({ name: 'special', hosts: allHosts, tasks: [web2Only] }),
	],
	preflight: [
		defineCheck({ name: 'secrets', run: forbidden }),
		defineCheck({ name: 'disk', hosts: web2, host: forbidden }),
		defineCheck({ name: 'everywhere', host: forbidden }),
	],
}));

const plan = (selection: Partial<Selection>): Plan => createPlan(config, { selectors: [], ...selection });

const hostTasks = (result: Plan): Record<string, readonly string[]> => (
	Object.fromEntries(result.hosts.map((host) => [host.name, host.taskIds]))
);

describe('createPlan', () => {
	describe('selectors', () => {
		it.each([
			[['base'], ['base:packages', 'base:sshd', 'base:ufw']],
			[['base:sshd'], ['base:sshd']],
			[['base:*'], ['base:packages', 'base:sshd', 'base:ufw']],
			[['*:ufw'], ['base:ufw']],
			[['b*:s*'], ['base:sshd']],
			// the order of the selectors, not of the config
			[['base:ufw', 'base:packages'], ['base:ufw', 'base:packages']],
			// every match is a run: a repeated task gets `#2`, like in a flow
			[['base:ufw', 'base:ufw', 'base:packages'], ['base:ufw', 'base:ufw#2', 'base:packages']],
			// a module and one of its tasks: the task runs twice
			[['base', 'base:ufw'], ['base:packages', 'base:sshd', 'base:ufw', 'base:ufw#2']],
		])('%j selects %j', (selectors, expected) => {
			expect(plan({ selectors }).tasks.map((task) => task.id)).toEqual(expected);
		});

		it('a selector that matches nothing is an error', () => {
			expect(plan({ selectors: ['base', 'bsae:sshd'] }).errors)
				.toEqual([{ code: 'core.plan.unmatched-selector', params: { selector: 'bsae:sshd' } }]);
		});

		it.each(['base:sshd:extra', 'base:', ':', 'base!:sshd'])('a selector of a wrong shape %s is an error', (selector) => {
			expect(plan({ selectors: ['base', selector] }).errors).toEqual([{ code: 'core.plan.invalid-selector', params: { selector } }]);
		});

		it('`:ufw` is a root task: here there is none, so it matches nothing', () => {
			expect(plan({ selectors: [':ufw'] }).errors).toEqual([{ code: 'core.plan.unmatched-selector', params: { selector: ':ufw' } }]);
		});

		it('no selectors is an error', () => {
			expect(plan({}).errors).toEqual([{ code: 'core.plan.no-selectors', params: {} }]);
		});
	});

	describe('`!` confirms dangerous tasks', () => {
		const confirmed = (result: Plan): string[] => result.tasks.filter((task) => task.confirmed).map((task) => task.id);

		it.each([
			[['base:sshd!'], ['base:sshd']],
			[['base!'], ['base:sshd']],
			[['*:s*!'], ['base:sshd']],
			// `!` confirms the runs of its own selector only
			[['base', 'base:sshd!'], ['base:sshd#2']],
			[['base:sshd!', 'base:sshd'], ['base:sshd']],
			[['base:sshd'], []],
		])('%j confirms %j', (selectors, expected) => {
			expect(confirmed(plan({ selectors }))).toEqual(expected);
		});

		it('`!` on a selector without dangerous tasks is a warning, not an error', () => {
			const result = plan({ selectors: ['base:ufw!'] });

			expect(result.errors).toEqual([]);
			expect(result.tasks.map((task) => task.id)).toEqual(['base:ufw']);
			expect(result.warnings).toEqual([{ code: 'core.plan.nothing-to-confirm', params: { selector: 'base:ufw!', flow: false } }]);
		});

		it('an unmatched selector is reported as written', () => {
			expect(plan({ selectors: ['bsae:sshd!'] }).errors)
				.toEqual([{ code: 'core.plan.unmatched-selector', params: { selector: 'bsae:sshd!' } }]);
		});
	});

	describe('filters', () => {
		it('--tags keeps tasks with any of the tags, --skip-tags removes them', () => {
			expect(plan({ selectors: ['base'], tags: ['security'] }).tasks.map((task) => task.id)).toEqual(['base:sshd', 'base:ufw']);
			expect(plan({ selectors: ['base'], skipTags: ['slow'] }).tasks.map((task) => task.id)).toEqual(['base:packages', 'base:sshd']);
		});

		it('--start-at skips every task before it', () => {
			expect(plan({ selectors: ['base'], startAt: 'base:sshd' }).tasks.map((task) => task.id)).toEqual(['base:sshd', 'base:ufw']);
		});

		it('--start-at takes the id of a run, so it can start at a repeat', () => {
			expect(plan({ selectors: ['base:ufw', 'base:packages', 'base:ufw'], startAt: 'base:ufw#2' }).tasks.map((task) => task.id))
				.toEqual(['base:ufw#2']);
		});

		it('--tags drops single runs', () => {
			expect(plan({ selectors: ['base:ufw', 'base:packages', 'base:ufw'], tags: ['security'] }).tasks.map((task) => task.id))
				.toEqual(['base:ufw', 'base:ufw#2']);
		});

		it('--start-at with a task outside the plan is an error', () => {
			expect(plan({ selectors: ['base:ufw'], startAt: 'base:sshd' }).errors)
				.toEqual([{ code: 'core.plan.unknown-start-at', params: { runId: 'base:sshd' } }]);
		});
	});

	describe('order', () => {
		it('a selected dependency that comes later runs right before the first task that needs it, with a warning', () => {
			const result = plan({ selectors: ['docker', 'base'] });

			expect(result.tasks.map((task) => task.id)).toEqual(['base:packages', 'docker:install', 'base:sshd', 'base:ufw']);
			expect(result.warnings)
				.toEqual([{ code: 'core.plan.dependency-moved', params: { dependencyId: 'base:packages', taskId: 'docker:install' } }]);
		});

		it('a dependency that already ran satisfies the later runs: nothing moves, no warning', () => {
			const result = plan({ selectors: ['base:packages', 'base:sshd', 'docker'] });

			expect(result.tasks.map((task) => task.id)).toEqual(['base:packages', 'base:sshd', 'docker:install']);
			expect(result.warnings).toEqual([]);
		});

		it('only the next run of a repeated dependency moves; the later repeat stays where it is', () => {
			expect(plan({ selectors: ['base:sshd', 'base:packages', 'base:ufw', 'base:packages'] }).tasks.map((task) => task.id))
				.toEqual(['base:packages', 'base:sshd', 'base:ufw', 'base:packages#2']);
		});

		it('does not add unselected dependencies, but warns about them', () => {
			const result = plan({ selectors: ['base:sshd', 'docker'] });

			expect(result.tasks.map((task) => task.id)).toEqual(['base:sshd', 'docker:install']);
			expect(result.warnings).toEqual([
				{ code: 'core.plan.missing-dependencies', params: { taskId: 'base:sshd', missing: ['base:packages'] } },
				{ code: 'core.plan.missing-dependencies', params: { taskId: 'docker:install', missing: ['base:packages'] } },
			]);
		});

		it('--with-deps adds a dependency once, before the first task that needs it', () => {
			const result = plan({ selectors: ['base:sshd', 'docker', 'base:sshd'], withDeps: true });

			expect(result.tasks.map((task) => task.id)).toEqual(['base:packages', 'base:sshd', 'docker:install', 'base:sshd#2']);
			expect(result.warnings).toEqual([]);
		});
	});

	describe('hosts', () => {
		it('task with hosts, no --hosts: every host of the task', () => {
			expect(hostTasks(plan({ selectors: ['base:ufw'] }))).toEqual({ web1: ['base:ufw'], web2: ['base:ufw'] });
		});

		it('task with hosts, --hosts: the intersection, groups resolved', () => {
			expect(hostTasks(plan({ selectors: ['base:ufw'], hosts: ['public'] }))).toEqual({ web1: ['base:ufw'] });
			expect(hostTasks(plan({ selectors: ['base:ufw'], hosts: ['all'] }))).toEqual({ web1: ['base:ufw'], web2: ['base:ufw'] });
		});

		it('task without hosts, no --hosts: an error listing every such task, even with bound tasks in the plan', () => {
			expect(plan({ selectors: ['maintenance', 'base:ufw'] }).errors)
				.toEqual([{ code: 'core.plan.unbound-tasks', params: { taskIds: ['maintenance:reboot', 'maintenance:prune'] } }]);
		});

		it('task without hosts, --hosts: the hosts from --hosts', () => {
			expect(hostTasks(plan({ selectors: ['maintenance:reboot'], hosts: ['web2'] }))).toEqual({ web2: ['maintenance:reboot'] });
		});

		it('--hosts not intersecting the task: a warning and the task leaves the plan', () => {
			const result = plan({ selectors: ['special', 'base:ufw'], hosts: ['web1'] });

			expect(result.tasks.map((task) => task.id)).toEqual(['base:ufw']);
			expect(result.warnings).toEqual([
				{ code: 'core.plan.excluded-task', params: { taskId: 'special:web2-only', hostNames: ['web2'], selected: ['web1'] } },
			]);
		});

		describe('chooseFrom', () => {
			const web3 = defineHost({ name: 'web3', connection: { host: '10.0.0.3' } });
			const status = defineTask({ name: 'status', run: forbidden });
			const restart = defineTask({ name: 'restart', run: forbidden });
			const upload = defineTask({ name: 'upload', run: forbidden });
			const pruneImages = defineTask({ name: 'prune', hosts: chooseFrom([web1, web2]), run: forbidden });
			const withChoice = validateConfig(defineConfig({
				hosts: [web1, web2, web3],
				groups: [publicHosts],
				modules: [
					defineModule({ name: 'docker', hosts: chooseFrom(allHosts), tasks: [status, restart] }),
					defineModule({ name: 'backups', hosts: allHosts, tasks: [upload, pruneImages] }),
				],
				flows: [defineFlow({ name: 'cleanup', hosts: [web2, web3], tasks: [pruneImages] })],
			}));
			const planWith = (selection: Partial<Selection>): Plan => createPlan(withChoice, { selectors: [], ...selection });

			it('without --hosts: a host choice out of the allowed hosts, and the plan can\'t run', () => {
				const result = planWith({ selectors: ['docker', 'backups:upload'] });

				expect(result.hostChoice).toEqual({ taskIds: ['docker:status', 'docker:restart'], hostNames: ['web1', 'web2', 'web3'] });
				expect(result.errors).toEqual([
					{
						code: 'core.plan.choose-hosts',
						params: { taskIds: ['docker:status', 'docker:restart'], hostNames: ['web1', 'web2', 'web3'] },
					},
				]);
				expect(JSON.parse(JSON.stringify(result))).toEqual(result);
			});

			it('the choice is only out of its own hosts', () => {
				expect(planWith({ selectors: ['backups:prune'] }).hostChoice)
					.toEqual({ taskIds: ['backups:prune'], hostNames: ['web1', 'web2'] });
			});

			it('with --hosts: a plain plan', () => {
				const result = planWith({ selectors: ['docker:restart'], hosts: ['public'] });

				expect(result.hostChoice).toBeUndefined();
				expect(result.errors).toEqual([]);
				expect(hostTasks(result)).toEqual({ web1: ['docker:restart'] });
			});

			it('--hosts outside chooseFrom: a warning and the task leaves the plan', () => {
				const result = planWith({ selectors: ['backups'], hosts: ['web3'] });

				expect(hostTasks(result)).toEqual({ web3: ['backups:upload'] });
				expect(result.warnings).toEqual([
					{
						code: 'core.plan.excluded-task',
						params: { taskId: 'backups:prune', hostNames: ['web1', 'web2'], selected: ['web3'] },
					},
				]);
			});

			it('in a flow: the hosts of the flow it is allowed on, without a question', () => {
				const result = planWith({ selectors: ['@cleanup'] });

				expect(result.hostChoice).toBeUndefined();
				expect(hostTasks(result)).toEqual({ web2: ['backups:prune'] });
			});
		});

		it('an empty plan after the filters is an error', () => {
			expect(plan({ selectors: ['special'], hosts: ['web1'] }).errors)
				.toEqual([{ code: 'core.plan.empty', params: {} }]);
		});

		it('an unknown name in --hosts is an error', () => {
			expect(plan({ selectors: ['base'], hosts: ['web9'] }).errors)
				.toContainEqual({ code: 'core.plan.unknown-host', params: { name: 'web9' } });
		});

		it('hosts keep the registration order and run the plan in the order of the selectors', () => {
			expect(plan({ selectors: ['special', 'base:packages'] }).hosts).toEqual([
				{ name: 'web1', taskIds: ['base:packages'] },
				{ name: 'web2', taskIds: ['special:web2-only', 'base:packages'] },
			]);
		});

		it('a repeat keeps its number on every host, even where an earlier run is excluded', () => {
			expect(plan({ selectors: ['special', 'base:packages', 'special'] }).hosts).toEqual([
				{ name: 'web1', taskIds: ['base:packages'] },
				{ name: 'web2', taskIds: ['special:web2-only', 'base:packages', 'special:web2-only#2'] },
			]);
		});
	});

	it('describes tasks for the frontends, including dangerous ones', () => {
		expect(plan({ selectors: ['base:sshd'] }).tasks).toEqual([{
			id: 'base:sshd',
			taskId: 'base:sshd',
			moduleName: 'base',
			name: 'sshd',
			tags: ['security'],
			dangerous: 'may break ssh',
		}]);
	});

	it('plans preflight checks on the hosts of the plan', () => {
		expect(plan({ selectors: ['base'], hosts: ['web1'] }).preflight).toEqual([
			{ name: 'secrets', runsOnce: true, hostNames: [] },
			{ name: 'everywhere', runsOnce: false, hostNames: ['web1'] },
		]);
		expect(plan({ selectors: ['base'] }).preflight).toEqual([
			{ name: 'secrets', runsOnce: true, hostNames: [] },
			{ name: 'disk', runsOnce: false, hostNames: ['web2'] },
			{ name: 'everywhere', runsOnce: false, hostNames: ['web1', 'web2'] },
		]);
	});

	describe('preflight of a module', () => {
		const compose = defineCheck({ name: 'compose', host: forbidden });
		const registry = defineCheck({ name: 'registry', hosts: web1, host: forbidden });
		const once = defineCheck({ name: 'once', run: forbidden });
		const files = defineTask({ name: 'files', run: forbidden });
		const web2Files = defineTask({ name: 'web2-files', hosts: web2, run: forbidden });
		const moduleConfig = validateConfig(defineConfig({
			hosts: [web1, web2],
			modules: [
				defineModule({ name: 'base', hosts: allHosts, tasks: [packages] }),
				defineModule({ name: 'deploy', hosts: allHosts, tasks: [files, web2Files], preflight: [compose, registry, once] }),
			],
			flows: [defineFlow({ name: 'release', hosts: allHosts, tasks: [packages, web2Files] })],
		}));
		const planOf = (selection: Partial<Selection>): Plan => createPlan(moduleConfig, { selectors: [], ...selection });

		it('only where the plan runs a task of the module, within the hosts of the check', () => {
			expect(planOf({ selectors: ['deploy'] }).preflight).toEqual([
				{ name: 'compose', runsOnce: false, hostNames: ['web1', 'web2'] },
				{ name: 'registry', runsOnce: false, hostNames: ['web1'] },
				{ name: 'once', runsOnce: true, hostNames: [] },
			]);
			// `base` runs on both hosts, `deploy` only on web2: `registry` (web1) has nowhere to run
			expect(planOf({ selectors: ['@release'] }).preflight).toEqual([
				{ name: 'compose', runsOnce: false, hostNames: ['web2'] },
				{ name: 'once', runsOnce: true, hostNames: [] },
			]);
		});

		it('a plan without tasks of the module has none of its checks, `run` included', () => {
			expect(planOf({ selectors: ['base'] }).preflight).toEqual([]);
			expect(planOf({ selectors: ['deploy', 'base'], startAt: 'base:packages' }).preflight).toEqual([]);
		});
	});

	describe('vars', () => {
		const edge = defineHost({
			name: 'edge',
			connection: { host: '10.0.0.3' },
			vars: { databaseUrl: () => 'postgresql://edge', port: 5432, unrelated: true },
		});
		const backup = defineTask({
			name: 'backup',
			hosts: edge,
			vars: {
				databaseUrl: Type.String(),
				port: Type.Number(),
				dumpsDirectory: Type.String(),
				database: Type.Optional(Type.String()),
				tables: Type.String({ default: 'all' }),
				retries: Type.Number({ default: 3 }),
			},
			run: forbidden,
		});
		const sizeCheck = defineCheck({
			name: 'size',
			hosts: edge,
			vars: { minimumMegabytes: Type.Number({ default: 10 }) },
			host: forbidden,
		});
		const varsConfig = validateConfig(defineConfig({
			hosts: [web1, edge],
			modules: [
				defineModule({ name: 'postgres', tasks: [backup] }),
				defineModule({ name: 'base', hosts: allHosts, tasks: [packages] }),
			],
			preflight: [sizeCheck],
			vars: { dumpsDirectory: 'local/backups' },
		}));
		const planVars = (selectors: string[], cliVars: Record<string, string> = {}): Plan => (
			createPlan(varsConfig, { selectors }, cliVars)
		);

		it('lists the declared vars of the tasks and checks with every level that sets them, from the least specific', () => {
			expect(planVars(['postgres'], { database: 'cms-db', dumpsDirectory: '/tmp/dumps' }).vars).toEqual([
				{ key: 'databaseUrl', level: 'host', owner: 'edge', kind: 'function' },
				{ key: 'port', level: 'host', owner: 'edge', kind: 'value', value: '5432' },
				{ key: 'dumpsDirectory', level: 'config', kind: 'value', value: 'local/backups' },
				{ key: 'dumpsDirectory', level: 'cli', kind: 'value', value: '/tmp/dumps' },
				{ key: 'database', level: 'cli', kind: 'value', value: 'cms-db' },
				{ key: 'tables', level: 'default', owner: 'postgres:backup', kind: 'value', value: 'all' },
				{ key: 'retries', level: 'default', owner: 'postgres:backup', kind: 'value', value: '3' },
				{ key: 'minimumMegabytes', level: 'default', owner: 'size', kind: 'value', value: '10' },
			]);
			expect(planVars(['postgres']).vars)
				.toContainEqual({ key: 'database', level: 'default', owner: 'postgres:backup', kind: 'unset' });
		});

		it('a `--var` that no task of the plan declares is an error: a typo must not pass silently', () => {
			expect(planVars(['postgres'], { databse: 'cms-db' }).errors).toEqual([{
				code: 'core.vars.unknown-cli',
				params: {
					key: 'databse',
					declaredKeys: ['databaseUrl', 'port', 'dumpsDirectory', 'database', 'tables', 'retries', 'minimumMegabytes'],
				},
			}]);
			// a host var is not declared by a task: `unrelated` is only in `ctx.vars`
			expect(planVars(['postgres'], { unrelated: 'false' }).errors[0])
				.toMatchObject({ code: 'core.vars.unknown-cli', params: { key: 'unrelated' } });
			// `database` belongs to `postgres:backup`, which is not in this plan; the check on `edge` still is
			expect(planVars(['base'], { database: 'cms-db' }).errors).toEqual([
				{ code: 'core.vars.unknown-cli', params: { key: 'database', declaredKeys: ['minimumMegabytes'] } },
			]);
		});

		it('converts `--var` by the schema and reports what does not fit once, without the host', () => {
			expect(planVars(['postgres'], { retries: '5' }).errors).toEqual([]);
			expect(planVars(['postgres'], { retries: 'many' }).errors).toEqual([{
				code: 'core.vars.invalid',
				params: { key: 'retries', level: 'cli', ownerKind: 'task', owner: 'postgres:backup', detail: 'must be number' },
			}]);
		});

		it('a `--var` that does not fit a task on several hosts is one error, not one per host', () => {
			const everywhere = defineTask({ name: 'everywhere', hosts: [web1, edge], vars: { retries: Type.Number() }, run: forbidden });
			const sharedConfig = validateConfig(defineConfig({
				hosts: [web1, edge],
				modules: [defineModule({ name: 'shared', tasks: [everywhere] })],
			}));

			expect(createPlan(sharedConfig, { selectors: ['shared'] }, { retries: 'many' }).errors).toEqual([{
				code: 'core.vars.invalid',
				params: { key: 'retries', level: 'cli', ownerKind: 'task', owner: 'shared:everywhere', detail: 'must be number' },
			}]);
		});

		it('checks every pair «host × task» with the values known before the run; functions wait for the run', () => {
			const strict = defineTask({
				name: 'strict',
				hosts: [web1, edge],
				vars: { port: Type.Number(), databaseUrl: Type.String() },
				run: forbidden,
			});
			const strictConfig = validateConfig(defineConfig({
				hosts: [web1, edge],
				modules: [defineModule({ name: 'check', tasks: [strict] })],
			}));

			expect(createPlan(strictConfig, { selectors: ['check'] }).errors).toEqual([
				{ code: 'core.vars.missing', params: { key: 'port', ownerKind: 'task', owner: 'check:strict', hostName: 'web1' } },
				{ code: 'core.vars.missing', params: { key: 'databaseUrl', ownerKind: 'task', owner: 'check:strict', hostName: 'web1' } },
			]);
		});
	});

	it('is serializable data', () => {
		const result = plan({ selectors: ['base', 'docker'], hosts: ['all'] });

		expect(structuredClone(result)).toEqual(result);
		expect(JSON.parse(JSON.stringify(result))).toEqual(result);
	});
});

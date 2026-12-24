import { describe, expect, it } from 'vitest';

import type { CoreIssue } from '../../shared/index.ts';
import { allHosts } from '../built-in/index.ts';
import {
	chooseFrom,
	defineCheck,
	defineConfig,
	defineFlow,
	defineGroup,
	defineHost,
	defineModule,
	defineTask,
} from '../define/index.ts';
import type { Config, TaskHosts } from '../define/index.ts';

import { ConfigValidationError } from './config-validation-error.ts';
import { validateConfig } from './validate-config.ts';

const noop = async (): Promise<void> => {};

const web1 = defineHost({ name: 'web1', connection: { host: '10.0.0.1' } });
const web2 = defineHost({ name: 'web2', connection: { host: '10.0.0.2', jumpHost: web1 } });
const web3 = defineHost({ name: 'web3', connection: { host: '10.0.0.3' } });
const publicHosts = defineGroup({ name: 'public', hosts: [web1] });

const collectIssues = (config: Config): readonly CoreIssue[] => {
	try {
		validateConfig(config);
	} catch (error) {
		if (error instanceof ConfigValidationError) {
			return error.issues;
		}

		throw error;
	}

	return [];
};

describe('validateConfig', () => {
	describe('hosts and groups', () => {
		it('resolves allHosts into every registered host and keeps registration order', () => {
			const config = validateConfig(defineConfig({
				hosts: [web1, web2, web3],
				groups: [publicHosts, defineGroup({ name: 'reversed', hosts: [web3, web1] })],
				modules: [],
			}));

			expect(config.groups).toEqual([
				{ name: 'all', hostNames: ['web1', 'web2', 'web3'] },
				{ name: 'public', hostNames: ['web1'] },
				{ name: 'reversed', hostNames: ['web1', 'web3'] },
			]);
		});

		it('resolves nested groups', () => {
			const inner = defineGroup({ name: 'inner', hosts: [web2] });
			const outer = defineGroup({ name: 'outer', hosts: [inner, web3] });
			const config = validateConfig(defineConfig({ hosts: [web1, web2, web3], groups: [inner, outer], modules: [] }));

			expect(config.groups.find((group) => group.name === 'outer')?.hostNames).toEqual(['web2', 'web3']);
		});

		it('reserves the name `all`', () => {
			const allHost = defineHost({ name: 'all', connection: { host: 'localhost' } });
			const allGroup = defineGroup({ name: 'all', hosts: [web1] });

			const config = defineConfig({ hosts: [web1, allHost], groups: [allGroup], modules: [] });

			expect(collectIssues(config)).toEqual(expect.arrayContaining([
				{ code: 'core.config.reserved-name', params: { kind: 'host', name: 'all' } },
				{ code: 'core.config.reserved-name', params: { kind: 'group', name: 'all' } },
			]));
		});

		it('does not accept allHosts in groups', () => {
			expect(collectIssues(defineConfig({ hosts: [web1], groups: [allHosts], modules: [] }))).toEqual([
				{ code: 'core.config.all-hosts-in-groups', params: {} },
			]);
		});

		it('requires unique names across hosts and groups', () => {
			const duplicateHost = defineHost({ name: 'web1', connection: { host: '10.0.0.9' } });
			const groupNamedAsHost = defineGroup({ name: 'web3', hosts: [web1] });

			expect(collectIssues(defineConfig({
				hosts: [web1, duplicateHost, web3],
				groups: [groupNamedAsHost],
				modules: [],
			}))).toEqual([
				{ code: 'core.config.duplicate-host-name', params: { name: 'web1' } },
				{ code: 'core.config.duplicate-host-name', params: { name: 'web3' } },
			]);
		});

		it('rejects names that cannot be used in selectors', () => {
			const badHost = defineHost({ name: 'web,1', connection: { host: 'localhost' } });
			const badGroup = defineGroup({ name: 'my group', hosts: [badHost] });

			expect(collectIssues(defineConfig({ hosts: [badHost], groups: [badGroup], modules: [] }))).toEqual([
				{ code: 'core.config.invalid-name', params: { subject: 'host', name: 'web,1' } },
				{ code: 'core.config.invalid-name', params: { subject: 'group', name: 'my group' } },
			]);
		});

		it('requires the jump host to be registered', () => {
			expect(collectIssues(defineConfig({ hosts: [web2], modules: [] }))).toEqual([
				{ code: 'core.config.unregistered-host', params: { kind: 'host', name: 'web1', ownerKind: 'jump-host', owner: 'web2' } },
			]);
		});

		it('rejects an invalid connectTimeout of the connection and the bootstrap one', () => {
			const host = defineHost({
				name: 'slow',
				connection: { host: 'localhost', connectTimeout: '10 seconds' },
				bootstrapConnection: { connectTimeout: -1 },
			});

			expect(collectIssues(defineConfig({ hosts: [host], modules: [] }))).toEqual([
				{ code: 'core.config.invalid-duration', params: { field: 'connectTimeout', hostName: 'slow', value: '10 seconds' } },
				{ code: 'core.config.invalid-duration', params: { field: 'connectTimeout', hostName: 'slow', value: '-1' } },
			]);
		});

		it('requires hosts of a registered group to be registered', () => {
			expect(collectIssues(defineConfig({ hosts: [web2], groups: [publicHosts], modules: [] }))).toEqual(expect.arrayContaining([
				{ code: 'core.config.unregistered-host', params: { kind: 'host', name: 'web1', ownerKind: 'group', owner: 'public' } },
			]));
		});
	});

	describe('modules and tasks', () => {
		it('builds task ids and resolves hosts from the task or the module', () => {
			const ownHostsTask = defineTask({ name: 'own', hosts: web2, run: noop });
			const inheritedTask = defineTask({ name: 'inherited', dependsOn: [ownHostsTask], run: noop });
			const freeTask = defineTask({ name: 'free', run: noop });

			const config = validateConfig(defineConfig({
				hosts: [web1, web2],
				groups: [publicHosts],
				modules: [
					defineModule({ name: 'base', hosts: publicHosts, tasks: [ownHostsTask, inheritedTask] }),
					defineModule({ name: 'maintenance', tasks: [freeTask] }),
				],
			}));

			expect(config.tasks.map(({ id, moduleName, hostNames, dependsOn }) => ({ id, moduleName, hostNames, dependsOn }))).toEqual([
				{ id: 'base:own', moduleName: 'base', hostNames: ['web2'], dependsOn: [] },
				{ id: 'base:inherited', moduleName: 'base', hostNames: ['web1'], dependsOn: ['base:own'] },
				{ id: 'maintenance:free', moduleName: 'maintenance', hostNames: undefined, dependsOn: [] },
			]);
			expect(config.modules.map((module) => module.taskIds)).toEqual([['base:own', 'base:inherited'], ['maintenance:free']]);
		});

		it('resolves allHosts in tasks into every registered host', () => {
			const config = validateConfig(defineConfig({
				hosts: [web1, web3],
				modules: [defineModule({ name: 'base', hosts: allHosts, tasks: [defineTask({ name: 'packages', run: noop })] })],
			}));

			expect(config.tasks[0].hostNames).toEqual(['web1', 'web3']);
		});

		it('reports an unregistered group used in a module', () => {
			expect(collectIssues(defineConfig({
				hosts: [web1],
				modules: [defineModule({ name: 'base', hosts: publicHosts, tasks: [] })],
			}))).toEqual([
				{ code: 'core.config.unregistered-host', params: { kind: 'group', name: 'public', ownerKind: 'module', owner: 'base' } },
			]);
		});

		it('reports an unregistered host used in a task', () => {
			expect(collectIssues(defineConfig({
				hosts: [web1],
				modules: [defineModule({ name: 'base', tasks: [defineTask({ name: 'sshd', hosts: [web1, web3], run: noop })] })],
			}))).toEqual([
				{ code: 'core.config.unregistered-host', params: { kind: 'host', name: 'web3', ownerKind: 'task', owner: 'base:sshd' } },
			]);
		});

		it('requires unique module names and unique task names inside a module', () => {
			expect(collectIssues(defineConfig({
				hosts: [],
				modules: [
					defineModule({
						name: 'base',
						tasks: [defineTask({ name: 'sshd', run: noop }), defineTask({ name: 'sshd', run: noop })],
					}),
					defineModule({ name: 'base', tasks: [] }),
				],
			}))).toEqual([
				{ code: 'core.config.duplicate-module', params: { module: 'base' } },
				{ code: 'core.config.duplicate-task', params: { taskId: 'base:sshd' } },
			]);
		});

		it('rejects module and task names that cannot be used in selectors', () => {
			expect(collectIssues(defineConfig({
				hosts: [],
				modules: [defineModule({ name: 'base:x', tasks: [defineTask({ name: 'ssh*', run: noop })] })],
			}))).toEqual([
				{ code: 'core.config.invalid-name', params: { subject: 'module', name: 'base:x' } },
				{ code: 'core.config.invalid-name', params: { subject: 'task', name: 'ssh*', moduleName: 'base:x' } },
			]);
		});

		it('does not allow the same task in several modules', () => {
			const sharedTask = defineTask({ name: 'shared', run: noop });

			expect(collectIssues(defineConfig({
				hosts: [],
				modules: [
					defineModule({ name: 'first', tasks: [sharedTask] }),
					defineModule({ name: 'second', tasks: [sharedTask] }),
				],
			}))).toEqual([
				{ code: 'core.config.task-in-modules', params: { taskIds: ['first:shared', 'second:shared'] } },
			]);
		});

		it('requires dependencies to belong to a registered module', () => {
			const orphanTask = defineTask({ name: 'orphan', run: noop });

			expect(collectIssues(defineConfig({
				hosts: [],
				modules: [defineModule({ name: 'base', tasks: [defineTask({ name: 'sshd', dependsOn: [orphanTask], run: noop })] })],
			}))).toEqual([
				{ code: 'core.config.unknown-dependency', params: { dependency: 'orphan', taskId: 'base:sshd' } },
			]);
		});

		it('reports dependency cycles', () => {
			const firstTask = defineTask({ name: 'first', run: noop });
			const secondTask = defineTask({ name: 'second', dependsOn: [firstTask], run: noop });

			// a cycle can't be built with constants, so it is closed by mutating the descriptor
			Object.assign(firstTask, { dependsOn: [secondTask] });

			expect(collectIssues(defineConfig({
				hosts: [],
				modules: [defineModule({ name: 'base', tasks: [firstTask, secondTask] })],
			}))).toEqual([
				{ code: 'core.config.dependency-cycle', params: { taskIds: ['base:first', 'base:second', 'base:first'] } },
			]);
		});
	});

	describe('task hosts', () => {
		const config = (moduleHosts: TaskHosts | undefined, taskHosts?: TaskHosts): Config =>
			defineConfig({
				hosts: [web1, web2, web3],
				groups: [publicHosts],
				modules: [defineModule({
					name: 'docker',
					...(moduleHosts === undefined ? {} : { hosts: moduleHosts }),
					tasks: [defineTask({
						name: 'restart',
						...(taskHosts === undefined ? {} : { hosts: taskHosts }),
						run: noop,
					})],
				})],
			});

		it('plain hosts: every one of them, nothing to choose', () => {
			expect(validateConfig(config([web1, web2])).tasks[0]).toMatchObject({ hostNames: ['web1', 'web2'], chooseHosts: false });
		});

		it('chooseFrom: the hosts to choose from', () => {
			expect(validateConfig(config(chooseFrom(allHosts))).tasks[0])
				.toMatchObject({ hostNames: ['web1', 'web2', 'web3'], chooseHosts: true });
		});

		it('tasks inherit chooseFrom from the module, a task overrides it', () => {
			expect(validateConfig(config(chooseFrom(allHosts), publicHosts)).tasks[0])
				.toMatchObject({ hostNames: ['web1'], chooseHosts: false });
			expect(validateConfig(config([web1, web2], chooseFrom(publicHosts))).tasks[0])
				.toMatchObject({ hostNames: ['web1'], chooseHosts: true });
		});

		it('no hosts at all: unbound', () => {
			expect(validateConfig(config(undefined)).tasks[0]).toMatchObject({ hostNames: undefined, chooseHosts: false });
		});

		it('an empty list is an error: of a task, of a module and inside chooseFrom', () => {
			expect(collectIssues(config(undefined, []))).toEqual([
				{ code: 'core.config.empty-hosts', params: { ownerKind: 'task', owner: 'docker:restart' } },
			]);
			expect(collectIssues(config([], [web1]))).toEqual([
				{ code: 'core.config.empty-hosts', params: { ownerKind: 'module', owner: 'docker' } },
			]);
			expect(collectIssues(config(chooseFrom([])))).toEqual([
				{ code: 'core.config.empty-hosts', params: { ownerKind: 'module', owner: 'docker' } },
			]);
		});

		it('an empty group is an error at the group, so no selector of it can be empty', () => {
			const emptyGroup = defineGroup({ name: 'staging', hosts: [] });

			const restart = defineTask({ name: 'restart', run: noop });

			expect(collectIssues(defineConfig({
				hosts: [web1],
				groups: [emptyGroup],
				modules: [defineModule({ name: 'docker', hosts: chooseFrom(emptyGroup), tasks: [restart] })],
			}))).toEqual([{ code: 'core.config.empty-group', params: { group: 'staging' } }]);
		});

		it('an empty list of a flow or a preflight check is an error', () => {
			const restart = defineTask({ name: 'restart', run: noop });

			expect(collectIssues(defineConfig({
				hosts: [web1],
				modules: [defineModule({ name: 'docker', hosts: web1, tasks: [restart] })],
				flows: [defineFlow({ name: 'setup', hosts: [], tasks: [restart] })],
				preflight: [defineCheck({ name: 'disk', hosts: [], host: noop })],
			}))).toEqual([
				{ code: 'core.config.empty-hosts', params: { ownerKind: 'flow', owner: 'setup' } },
				{ code: 'core.config.empty-hosts', params: { ownerKind: 'preflight', owner: 'disk' } },
			]);
		});

		it('references inside chooseFrom must be registered', () => {
			const stranger = defineHost({ name: 'stranger', connection: { host: '10.0.0.9' } });

			expect(collectIssues(config(undefined, chooseFrom([web1, stranger])))).toEqual([
				{
					code: 'core.config.unregistered-host',
					params: { kind: 'host', name: 'stranger', ownerKind: 'task', owner: 'docker:restart' },
				},
			]);
		});
	});

	describe('preflight', () => {
		it('resolves hosts of checks', () => {
			const config = validateConfig(defineConfig({
				hosts: [web1, web2],
				groups: [publicHosts],
				modules: [],
				preflight: [
					defineCheck({ name: 'everywhere', host: noop }),
					defineCheck({ name: 'public-only', hosts: publicHosts, host: noop }),
				],
			}));

			expect(config.preflight.map(({ check, hostNames }) => [check.name, hostNames])).toEqual([
				['everywhere', undefined],
				['public-only', ['web1']],
			]);
		});

		it('requires unique names, a body and registered hosts', () => {
			expect(collectIssues(defineConfig({
				hosts: [web1],
				modules: [],
				preflight: [
					defineCheck({ name: 'secrets', run: noop }),
					defineCheck({ name: 'secrets', run: noop }),
					defineCheck({ name: 'empty' }),
					defineCheck({ name: 'disk-space', hosts: web3, host: noop }),
				],
			}))).toEqual([
				{ code: 'core.config.preflight-repeated', params: { check: 'secrets' } },
				{ code: 'core.config.preflight-without-run', params: { check: 'empty' } },
				{
					code: 'core.config.unregistered-host',
					params: { kind: 'host', name: 'web3', ownerKind: 'preflight', owner: 'disk-space' },
				},
			]);
		});

		it('a check of modules: one check for all of them, with their names; of the config — of no module', () => {
			const compose = defineCheck({ name: 'compose', host: noop });
			const secrets = defineCheck({ name: 'secrets', run: noop });
			const config = validateConfig(defineConfig({
				hosts: [web1],
				modules: [
					defineModule({ name: 'deploy', tasks: [], preflight: [compose] }),
					defineModule({ name: 'monitoring', tasks: [], preflight: [compose] }),
				],
				preflight: [secrets],
			}));

			expect(config.preflight.map(({ check, moduleNames }) => [check.name, moduleNames])).toEqual([
				['secrets', undefined],
				['compose', ['deploy', 'monitoring']],
			]);
		});

		it('a check of modules: unique names, not in the config too', () => {
			const compose = defineCheck({ name: 'compose', host: noop });

			expect(collectIssues(defineConfig({
				hosts: [web1],
				modules: [
					defineModule({ name: 'deploy', tasks: [], preflight: [compose, compose] }),
					defineModule({ name: 'monitoring', tasks: [], preflight: [defineCheck({ name: 'compose', host: noop })] }),
					defineModule({ name: 'backups', tasks: [], preflight: [compose] }),
				],
				preflight: [compose],
			}))).toEqual([
				{ code: 'core.config.preflight-repeated', params: { check: 'compose', moduleName: 'deploy' } },
				{ code: 'core.config.preflight-in-config-and-module', params: { check: 'compose' } },
			]);

			expect(collectIssues(defineConfig({
				hosts: [web1],
				modules: [
					defineModule({ name: 'deploy', tasks: [], preflight: [compose] }),
					defineModule({ name: 'monitoring', tasks: [], preflight: [defineCheck({ name: 'compose', host: noop })] }),
				],
			}))).toEqual([{ code: 'core.config.preflight-name-clash', params: { check: 'compose' } }]);
		});
	});

	describe('defaults', () => {
		it('fills in missing defaults', () => {
			// parallel hosts: disabled until implemented
			// expect(validateConfig(defineConfig({ hosts: [], modules: [], defaults: { parallel: 2 } })).defaults).toEqual({
			// 	logDirectory: '.taskop/logs',
			// 	parallel: 2,
			// 	slowThresholdMs: 10_000,
			// });
			expect(validateConfig(defineConfig({ hosts: [], modules: [], defaults: { slowThresholdMs: 5000 } })).defaults).toEqual({
				logDirectory: '.taskop/logs',
				slowThresholdMs: 5000,
			});
		});

		it('validates values', () => {
			expect(collectIssues(defineConfig({
				hosts: [],
				modules: [],
				// parallel hosts: disabled until implemented
				// defaults: { logDirectory: '', parallel: 1.5, slowThresholdMs: -1 },
				defaults: { logDirectory: '', slowThresholdMs: -1 },
			}))).toEqual([
				// parallel hosts: disabled until implemented
				// { code: 'core.config.defaults-parallel', params: {} },
				{ code: 'core.config.defaults-slow-threshold', params: {} },
				{ code: 'core.config.defaults-log-directory', params: {} },
			]);
		});

		it('keepConnections: a duration above zero; zero would keep the masters forever', () => {
			expect(validateConfig(defineConfig({ hosts: [], modules: [], defaults: { keepConnections: '10m' } })).defaults)
				.toMatchObject({ keepConnections: '10m' });
			expect(collectIssues(defineConfig({ hosts: [], modules: [], defaults: { keepConnections: 'soon' } })))
				.toEqual([{ code: 'core.config.invalid-duration', params: { field: 'defaults.keepConnections', value: 'soon' } }]);
			expect(collectIssues(defineConfig({ hosts: [], modules: [], defaults: { keepConnections: '0s' } })))
				.toEqual([{ code: 'core.config.defaults-keep-connections', params: {} }]);
		});
	});

	it('reports all issues at once', () => {
		const config = defineConfig({
			hosts: [web2],
			modules: [defineModule({ name: 'base', hosts: publicHosts, tasks: [] })],
		});

		expect(() => validateConfig(config)).toThrow(ConfigValidationError);
		expect(() => validateConfig(config)).toThrow(expect.objectContaining({
			code: 'core.config.validation',
			details: {
				issues: [
					{
						code: 'core.config.unregistered-host',
						params: { kind: 'host', name: 'web1', ownerKind: 'jump-host', owner: 'web2' },
					},
					{
						code: 'core.config.unregistered-host',
						params: { kind: 'group', name: 'public', ownerKind: 'module', owner: 'base' },
					},
				],
			},
		}));
	});
});

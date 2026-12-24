import { mkdtempSync, rmSync } from 'node:fs';
import path from 'node:path';

import { Type } from 'typebox';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
	chooseFrom,
	ConfigLoadError,
	ConfigValidationError,
	defineConfig,
	defineFlow,
	defineGroup,
	defineHost,
	defineModule,
	defineTask,
} from '../config/index.ts';
import type { Config, ConfigSource } from '../config/index.ts';
import { PlanError } from '../plan/index.ts';
import { ask, remote } from '../primitives/index.ts';
import type { RunEvent } from '../run-model/index.ts';
import type { RunHandle } from '../runner/index.ts';
import { nonInteractive } from '../services/index.ts';
import type { ClockSpec, Runtime } from '../services/index.ts';
import { scriptedInteraction } from '../services/interaction/interaction.fake.ts';
import { createFakeRuntime, createFakeTransport } from '../services/transport/transport.fake.ts';
import type { FakeTransport } from '../services/transport/transport.fake.ts';

import { createTaskop } from './create-taskop.ts';
import { HostFilterError, TaskopUnsupportedError } from './taskop-errors.ts';
import type { Taskop } from './taskop.types.ts';

const web1 = defineHost({ name: 'web1', description: 'Gateway', connection: { host: '10.0.0.1', user: 'root' } });
const web2 = defineHost({ name: 'web2', connection: { host: '10.0.0.2', user: 'root', jumpHost: web1 } });
const publicHosts = defineGroup({ name: 'public', hosts: [web1] });

const packagesTask = defineTask({
	name: 'packages',
	description: 'Packages',
	tags: ['apt'],
	vars: { release: Type.String({ default: 'stable' }) },
	run: async (ctx) => {
		await remote(ctx)`apt-get install -y ufw`;
	},
});
const sshdTask = defineTask({
	name: 'sshd',
	hosts: publicHosts,
	dangerous: 'May break ssh',
	dependsOn: [packagesTask],
	run: async (ctx) => {
		await remote(ctx)`systemctl reload ssh`;
	},
});
const askTask = defineTask({
	name: 'ask',
	run: async (ctx) => {
		if (await ask(ctx).confirm({ message: 'Continue?' })) {
			await remote(ctx)`echo confirmed`;
		}
	},
});
const statusTask = defineTask({
	name: 'status',
	run: async (ctx) => {
		await remote(ctx)`docker ps`;
	},
});

const SampleConfig: Config = defineConfig({
	hosts: [web1, web2],
	groups: [publicHosts],
	modules: [
		defineModule({ name: 'base', description: 'Base setup', hosts: [web1, web2], tasks: [packagesTask, sshdTask] }),
		defineModule({ name: 'prompt', hosts: web1, tasks: [askTask] }),
		defineModule({ name: 'docker', hosts: chooseFrom([web1, web2]), tasks: [statusTask] }),
	],
	flows: [defineFlow({ name: 'setup-web1', description: 'Set up web1', hosts: web1, tasks: [packagesTask, packagesTask] })],
	vars: { domain: 'example.com' },
	// parallel hosts: disabled until implemented
	// defaults: { parallel: 3 },
	defaults: { slowThresholdMs: 5000 },
});

const collectEvents = (source: Pick<Taskop | RunHandle, 'subscribe'>): RunEvent[] => {
	const events: RunEvent[] = [];

	source.subscribe((event) => {
		events.push(event);
	});

	return events;
};

type TaskopFactory = (source: ConfigSource, runtime: Runtime) => Promise<Taskop>;

const FixedClock: ClockSpec = { kind: 'fixed', timestamp: Date.UTC(2026, 0, 1) };

// The same suite for every isolation: the facade behaves the same wherever the config is loaded.
const implementations: readonly (readonly [string, TaskopFactory])[] = [
	['none', async (source, runtime): Promise<Taskop> => createTaskop({ isolation: 'none', source, runtime, clock: FixedClock })],
];

describe.each(implementations)('createTaskop (%s)', (_, create) => {
	let directory: string;
	let transports: Record<string, FakeTransport>;

	// short and of its own: under the long temporary directory of macOS the control sockets would move to the shared
	// `/tmp/taskop-cm-<uid>` of real runs
	beforeEach(() => {
		directory = mkdtempSync('/tmp/taskop-facade-');
		transports = { web1: createFakeTransport(), web2: createFakeTransport() };
	});

	afterEach(() => {
		rmSync(directory, { recursive: true, force: true });
	});

	const runtime = (): Runtime => createFakeRuntime({ remote: ({ hostName }) => transports[hostName] });

	const open = async (config: Config = SampleConfig): Promise<Taskop> => create({ loader: 'memory', config, directory }, runtime());

	describe('session', () => {
		it('tells how the config was loaded', async () => {
			const taskop = await open();

			expect(taskop.load).toEqual({ path: directory, loader: 'memory', durationMs: 0 });
			// parallel hosts: disabled until implemented
			// expect(taskop.defaults.parallel).toBe(3);
			expect(taskop.defaults.slowThresholdMs).toBe(5000);
		});

		it('resolves paths against the directory of the config', async () => {
			expect((await open()).paths).toEqual({
				configDirectory: directory,
				controlDirectory: path.join(directory, '.taskop/cm'),
				rootDirectory: directory,
			});
		});

		it('reload is not supported without a worker', async () => {
			await expect((await open()).reload()).rejects.toBeInstanceOf(TaskopUnsupportedError);
		});

		it('close resolves', async () => {
			await expect((await open()).close()).resolves.toBeUndefined();
		});
	});

	describe('errors', () => {
		it('a missing config file is a ConfigLoadError', async () => {
			const source: ConfigSource = { loader: 'node', directory, fileName: 'missing.config.ts' };

			await expect(create(source, runtime())).rejects.toBeInstanceOf(ConfigLoadError);
		});

		it('an invalid config is a ConfigValidationError', async () => {
			const invalid = defineConfig({ hosts: [web1], modules: [], defaults: { slowThresholdMs: -1 } });

			await expect(open(invalid)).rejects.toBeInstanceOf(ConfigValidationError);
		});

		it('unknown hosts of a query are a HostFilterError', async () => {
			await expect((await open()).tasks({ hosts: ['nope'] })).rejects.toBeInstanceOf(HostFilterError);
		});
	});

	describe('config', () => {
		it('describes hosts, groups and modules', async () => {
			const taskop = await open();

			expect(await taskop.hosts()).toEqual([{ name: 'web1', description: 'Gateway' }, { name: 'web2', jumpHost: 'web1' }]);
			expect(await taskop.groups()).toEqual(expect.arrayContaining([{ name: 'public', hostNames: ['web1'] }]));
			expect((await taskop.modules())[0]).toEqual({
				name: 'base',
				description: 'Base setup',
				root: false,
				taskIds: ['base:packages', 'base:sshd'],
			});
		});

		it('describes tasks as `taskop list` prints them', async () => {
			const tasks = await (await open()).tasks();

			expect(tasks.find((task) => task.id === 'base:packages')).toEqual({
				id: 'base:packages',
				moduleName: 'base',
				name: 'packages',
				description: 'Packages',
				tags: ['apt'],
				hostNames: ['web1', 'web2'],
				dependsOn: [],
				vars: ['release'],
			});
			expect(tasks.find((task) => task.id === 'base:sshd')).toMatchObject({
				dangerous: 'May break ssh',
				hostNames: ['web1'],
				dependsOn: ['base:packages'],
			});
			expect(tasks.find((task) => task.id === 'docker:status')).toMatchObject({ hostNames: ['web1', 'web2'], chooseHosts: true });
		});

		it('describes flows with the ids of their runs', async () => {
			expect(await (await open()).flows()).toEqual([{
				name: 'setup-web1',
				description: 'Set up web1',
				hostNames: ['web1'],
				taskIds: ['base:packages', 'base:packages'],
				runIds: ['base:packages', 'base:packages#2'],
			}]);
		});

		it('filters tasks and flows by hosts', async () => {
			const taskop = await open();

			expect((await taskop.tasks({ hosts: ['web2'] })).map((task) => task.id)).toEqual(['base:packages', 'docker:status']);
			expect(await taskop.flows({ hosts: ['web2'] })).toEqual([]);
		});
	});

	describe('plan', () => {
		it('returns the host choice as data, then plans with the chosen hosts', async () => {
			const taskop = await open();
			const asked = await taskop.plan({ selectors: ['docker'] });
			const chosen = await taskop.plan({ selectors: ['docker'], hosts: ['web2'] });

			expect(asked.hostChoice).toEqual({ taskIds: ['docker:status'], hostNames: ['web1', 'web2'] });
			expect(chosen.hostChoice).toBeUndefined();
			expect(chosen.errors).toEqual([]);
			expect(chosen.hosts).toEqual([{ name: 'web2', taskIds: ['docker:status'] }]);
		});
	});

	describe('run', () => {
		it('run.subscribe right after await gets every event: run.created, config.loaded, run.started with the request', async () => {
			const selection = { selectors: ['base:packages'], hosts: ['web1'] };
			const run = await (await open()).run(selection, { interaction: nonInteractive() });
			const events = collectEvents(run);

			await run.getResult();

			expect(events.slice(0, 3).map((event) => event.type)).toEqual(['run.created', 'config.loaded', 'run.started']);
			expect(events.at(-1)?.type).toBe('run.finished');
			expect(events.every((event) => event.runId === run.runId)).toBe(true);
			expect(events[1]).toMatchObject({ path: directory, loader: 'memory' });
			expect(events[2]).toMatchObject({ request: { kind: 'run', selection } });
		});

		it('runs on the given runtime and clock: transports of the hosts, fixed timestamps, zero durations', async () => {
			const run = await (await open()).run({ selectors: ['base:packages'], hosts: ['web2'] }, { interaction: nonInteractive() });
			const events = collectEvents(run);
			const result = await run.getResult();

			expect(transports.web2.scripts()).toContainEqual(expect.stringContaining('apt-get install -y ufw'));
			expect(transports.web1.scripts()).toEqual([]);
			expect(events.every((event) => event.timestamp === FixedClock.timestamp)).toBe(true);
			expect(result.durationMs).toBe(0);
		});

		// parallel hosts: disabled until implemented
		// then again "takes what the mode doesn't set from config.defaults"
		it('what the mode doesn\'t set is off', async () => {
			const selection = { selectors: ['base:packages'], hosts: ['web1'] };
			const run = await (await open()).run(selection, { mode: { check: true }, interaction: nonInteractive() });
			const events = collectEvents(run);

			await run.getResult();

			expect(events.find((event) => event.type === 'run.started')).toMatchObject({
				// parallel hosts: disabled until implemented
				// mode: { check: true, diff: false, parallel: 3, vars: {}, preflightOnly: false },
				mode: { check: true, diff: false, vars: {}, preflightOnly: false },
			});
		});

		it('runs a plan made by `plan`; the request is the selection of the plan', async () => {
			const taskop = await open();
			const plan = await taskop.plan({ selectors: ['docker'], hosts: ['web1'] });
			const run = await taskop.run(plan, { interaction: nonInteractive() });
			const events = collectEvents(run);
			const result = await run.getResult();

			expect(result.hosts.map((host) => host.name)).toEqual(['web1']);
			expect(transports.web1.scripts()).toContainEqual(expect.stringContaining('docker ps'));
			expect(events.find((event) => event.type === 'run.started')).toMatchObject({
				request: { kind: 'run', selection: { selectors: ['docker'], hosts: ['web1'] } },
			});
		});

		it('a plan with errors: run.rejected, and getResult rejects with PlanError', async () => {
			const run = await (await open()).run({ selectors: ['missing'] }, { interaction: nonInteractive() });
			const events = collectEvents(run);

			await expect(run.getResult()).rejects.toBeInstanceOf(PlanError);
			expect(events.map((event) => event.type)).toEqual(['run.created', 'config.loaded', 'run.rejected']);
			expect(events[2]).toMatchObject({ request: { kind: 'run', selection: { selectors: ['missing'] } } });
		});

		it('the events of a rejected run end without an error', async () => {
			const run = await (await open()).run({ selectors: ['missing'] }, { interaction: nonInteractive() });
			const types: string[] = [];

			for await (const event of run.events) {
				types.push(event.type);
			}

			expect(types.at(-1)).toBe('run.rejected');
		});

		it('sends the questions of a task to the given Interaction', async () => {
			const interaction = scriptedInteraction([{ kind: 'confirm', answer: true }]);

			await (await (await open()).run({ selectors: ['prompt:ask'] }, { interaction })).getResult();

			expect(interaction.requests.map(({ request }) => request.message)).toEqual(['Continue?']);
			expect(transports.web1.scripts()).toContainEqual(expect.stringContaining('echo confirmed'));
		});

		it('stops when the signal is aborted', async () => {
			const controller = new AbortController();
			const interaction = {
				...nonInteractive(),
				isInteractive: true,
				confirm: async (): Promise<boolean> => {
					controller.abort();

					return Promise.resolve(true);
				},
			};
			const run = await (await open()).run({ selectors: ['prompt:ask'] }, { interaction, signal: controller.signal });
			const result = await run.getResult();

			expect(result.aborted).toBe(true);
			expect(transports.web1.scripts()).not.toContainEqual(expect.stringContaining('echo confirmed'));
		});
	});

	describe('exec', () => {
		it('runs a one-off command on the given hosts', async () => {
			const exec = { command: 'uptime', hosts: ['public'] };
			const run = await (await open()).exec(exec, { interaction: nonInteractive() });
			const events = collectEvents(run);
			const result = await run.getResult();

			expect(result.hosts.map((host) => host.name)).toEqual(['web1']);
			expect(transports.web1.scripts()).toContainEqual(expect.stringContaining('uptime'));
			expect(events.find((event) => event.type === 'run.started')).toMatchObject({ request: { kind: 'exec', exec } });
		});

		it('unknown hosts: run.rejected, and getResult rejects with PlanError', async () => {
			const run = await (await open()).exec({ command: 'uptime', hosts: ['nope'] }, { interaction: nonInteractive() });
			const events = collectEvents(run);

			await expect(run.getResult()).rejects.toBeInstanceOf(PlanError);
			expect(events.at(-1)).toMatchObject({ type: 'run.rejected', request: { kind: 'exec' } });
		});
	});

	describe('taskop.subscribe', () => {
		it('gets the events of every run of the session, rejected ones too', async () => {
			const taskop = await open();
			const events = collectEvents(taskop);
			const first = await taskop.run({ selectors: ['base:packages'], hosts: ['web1'] }, { interaction: nonInteractive() });

			await first.getResult();

			const second = await taskop.run({ selectors: ['missing'] }, { interaction: nonInteractive() });

			await second.getResult().catch(() => {});

			const runIds = [...new Set(events.map((event) => event.runId))];

			expect(runIds).toEqual([first.runId, second.runId]);
			expect(events.filter((event) => event.runId === first.runId)[0].type).toBe('run.created');
			expect(events.at(-1)?.type).toBe('run.rejected');
		});

		it('stops after unsubscribe', async () => {
			const taskop = await open();
			const events: RunEvent[] = [];
			const unsubscribe = taskop.subscribe((event) => {
				events.push(event);
			});

			unsubscribe();
			await (await taskop.run({ selectors: ['base:packages'], hosts: ['web1'] }, { interaction: nonInteractive() })).getResult();

			expect(events).toEqual([]);
		});
	});

	describe('queries', () => {
		it('vars resolves the vars of hosts', async () => {
			const inspected = await (await open()).vars({ selectors: [], hosts: ['web1'] }, { vars: { color: 'red' } });

			expect(inspected.hosts[0].vars).toEqual([
				{ key: 'domain', value: 'example.com', level: 'config' },
				{ key: 'color', value: 'red', level: 'cli' },
			]);
		});

		it('facts reports unknown hosts as plan errors', async () => {
			expect((await (await open()).facts({ hosts: ['nope'] })).planErrors).toHaveLength(1);
		});

		it('connections and disconnect ask ssh about the sockets next to the config', async () => {
			const taskop = await open();

			expect(await taskop.connections()).toEqual([]);
			expect(await taskop.disconnect({ hosts: ['web1'] })).toEqual({ closed: [], errors: [] });
		});

		it('disconnect reports unknown hosts', async () => {
			expect((await (await open()).disconnect({ hosts: ['nope'] })).errors).toHaveLength(1);
		});
	});

	// what crosses a thread boundary must survive `postMessage`
	describe('data only', () => {
		it('results and events survive structuredClone', async () => {
			const taskop = await open();
			const events = collectEvents(taskop);
			const run = await taskop.run({ selectors: ['base'], hosts: ['all'] }, { interaction: nonInteractive() });
			const rejected = await taskop.run({ selectors: ['missing'] }, { interaction: nonInteractive() });
			const results = [
				taskop.load,
				taskop.paths,
				taskop.defaults,
				await taskop.hosts(),
				await taskop.groups(),
				await taskop.modules(),
				await taskop.tasks(),
				await taskop.flows(),
				await taskop.plan({ selectors: ['docker'] }),
				await run.getResult(),
				await rejected.getResult().catch(() => []),
				await taskop.vars({ selectors: ['base:packages'] }),
				await taskop.connections(),
			];

			expect(events.length).toBeGreaterThan(3);
			[...results, events].forEach((value) => {
				expect(structuredClone(value)).toStrictEqual(value);
			});
		});
	});
});

describe('createTaskop', () => {
	it('a worker is not supported yet', async () => {
		await expect(createTaskop({ isolation: 'worker', source: { loader: 'node', directory: '.' } }))
			.rejects.toBeInstanceOf(TaskopUnsupportedError);
	});

	it('a config in memory is refused for a worker at run time too', async () => {
		const source = { loader: 'memory', config: SampleConfig } as unknown as ConfigSource;

		await expect(createTaskop({ isolation: 'worker', source } as Parameters<typeof createTaskop>[0]))
			.rejects.toMatchObject({ code: 'core.facade.memory-in-worker' });
	});
});

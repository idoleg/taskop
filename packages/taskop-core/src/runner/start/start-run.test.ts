import { setTimeout as sleep } from 'node:timers/promises';

import type { TaskopText } from 'taskop-shell/errors';
import { Type } from 'typebox';
import { describe, expect, expectTypeOf, it } from 'vitest';

import {
	allHosts,
	cliVar,
	defineCheck,
	defineConfig,
	defineDeferredAction,
	defineFlow,
	defineHost,
	defineModule,
	defineTask,
	validateConfig,
} from '../../config/index.ts';
import { ContextExpiredError, reportAbandonedWork } from '../../context/index.ts';
import { CommandFailedError, SecretValueSchema } from '../../execution/index.ts';
import { createPlan, PlanError } from '../../plan/index.ts';
import { ask, connection, defer, ensure, hostMemo, log, maskSecret, remote } from '../../primitives/index.ts';
import { createRunState, reduceRunState } from '../../run-model/index.ts';
import { createFakeClock } from '../../services/clock/clock.fake.ts';
import { nonInteractive } from '../../services/index.ts';
import { scriptedInteraction } from '../../services/interaction/interaction.fake.ts';
import { createFakeRuntime, createFakeTransport } from '../../services/transport/transport.fake.ts';
import { parseDuration } from '../../shared/index.ts';

import type { Config, Task, VarsDefinition } from '../../config/index.ts';
import type { HostContext, RunMode, TaskContext, VarsContext } from '../../context/index.ts';
import type { Selection } from '../../plan/index.ts';
import type { RunEvent, RunResult } from '../../run-model/index.ts';
import type { CommandResult, Interaction, InteractionRequest } from '../../services/index.ts';
import type { FakeTransport } from '../../services/transport/transport.fake.ts';
import { RunFinishedError } from '../session/index.ts';
import { TestRunMode } from '../testing/context.fake.ts';

import { startRun } from './start-run.ts';

const noop = async (): Promise<void> => {};

// longer than any test: only the signal ends the wait
const LongWaitMs = parseDuration('1h');

const web1 = defineHost({ name: 'web1', connection: { host: '10.0.0.1', port: 2222, user: 'root' }, bootstrapConnection: { port: 22 } });
const web2 = defineHost({ name: 'web2', connection: { host: '10.0.0.2', user: 'root', jumpHost: web1 } });

interface Harness {
	readonly events: RunEvent[];
	readonly result: RunResult;
	readonly transports: Record<string, FakeTransport>;
}

interface RunOptions {
	readonly tasks: readonly Task[];
	readonly selection?: Partial<Selection>;
	readonly mode?: Partial<RunMode>;
	readonly interaction?: Interaction;
	readonly config?: Partial<Config>;
	readonly transports?: Record<string, FakeTransport>;
	readonly signal?: AbortSignal;
}

const runTasks = async ({ tasks, selection, mode, interaction, config, transports = {}, signal }: RunOptions): Promise<Harness> => {
	const validated = validateConfig(defineConfig({
		hosts: [web1, web2],
		modules: [defineModule({ name: 'base', hosts: allHosts, tasks })],
		...config,
	}));
	const plan = createPlan(validated, { selectors: ['base'], ...selection }, mode?.vars);
	const hostTransports: Record<string, FakeTransport> = {
		web1: transports.web1 ?? createFakeTransport(),
		web2: transports.web2 ?? createFakeTransport(),
	};
	const events: RunEvent[] = [];
	const handle = startRun(plan, {
		config: validated,
		mode: { ...TestRunMode, ...mode },
		interaction: interaction ?? nonInteractive({ yes: true }),
		clock: createFakeClock(),
		runId: 'run-1',
		runtime: createFakeRuntime({ remote: ({ hostName }) => hostTransports[hostName] }),
		signal,
	});

	handle.subscribe((event) => events.push(event));

	return { events, result: await handle.getResult(), transports: hostTransports };
};

const timeline = (events: readonly RunEvent[]): string[] => events.flatMap((event) => {
	switch (event.type) {
		case 'run.started':
		case 'run.finished':
			return [event.type];
		case 'host.connecting':
		case 'host.connected':
		case 'host.failed':
		case 'host.finished':
			return [`${event.type} ${event.hostName}`];
		case 'task.started':
			return [`${event.type} ${event.hostName} ${event.taskId}`];
		case 'task.finished':
			return [`${event.type} ${event.hostName} ${event.taskId} ${event.status}`];
		case 'task.skipped':
			return [`${event.type} ${event.hostName} ${event.taskId} ${event.reason}`];
		case 'deferred.started':
			return [`${event.type} ${event.hostName} ${event.actionName}`];
		case 'deferred.finished':
			return [`${event.type} ${event.hostName} ${event.actionName} ${event.status}`];
		case 'preflight.finished':
			return [`${event.type} ${event.checkName}${event.hostName ? ` ${event.hostName}` : ''} ${event.ok ? 'ok' : 'failed'}`];
		default:
			return [];
	}
});

const restartSsh = defineDeferredAction({
	name: 'restart-ssh',
	run: async (ctx) => {
		await remote(ctx)`systemctl restart ssh`;
	},
});

const configureTask = defineTask({
	name: 'configure',
	run: async (ctx) => {
		await remote(ctx)`write-config`;
		defer(ctx, restartSsh);
	},
});

const checkTask = defineTask({
	name: 'check',
	run: async (ctx) => {
		await remote(ctx, { readOnly: true })`cat /etc/hostname`;
	},
});

const failingTask = defineTask({
	name: 'broken',
	run: async (ctx) => {
		await remote(ctx)`exit-badly`;
	},
});

describe('startRun', () => {
	it('connects, then runs the whole plan host by host with deferred actions at the end', async () => {
		const { events, result } = await runTasks({ tasks: [configureTask, checkTask] });

		expect(timeline(events)).toEqual([
			'run.started',
			'host.connecting web1',
			'host.connected web1',
			'host.connecting web2',
			'host.connected web2',
			'task.started web1 base:configure',
			'task.finished web1 base:configure changed',
			'task.started web1 base:check',
			'task.finished web1 base:check ok',
			'deferred.started web1 restart-ssh',
			'deferred.finished web1 restart-ssh changed',
			'host.finished web1',
			'task.started web2 base:configure',
			'task.finished web2 base:configure changed',
			'task.started web2 base:check',
			'task.finished web2 base:check ok',
			'deferred.started web2 restart-ssh',
			'deferred.finished web2 restart-ssh changed',
			'host.finished web2',
			'run.finished',
		]);
		expect(result).toEqual({
			hosts: [
				{
					name: 'web1',
					status: 'changed',
					// the tasks and the deferred restart-ssh
					counters: { 'ok': 1, 'changed': 2, 'skipped': 0, 'failed': 0, 'would-change': 0 },
					durationMs: 0,
					deferred: { requested: ['restart-ssh'], executed: ['restart-ssh'] },
				},
				{
					name: 'web2',
					status: 'changed',
					counters: { 'ok': 1, 'changed': 2, 'skipped': 0, 'failed': 0, 'would-change': 0 },
					durationMs: 0,
					deferred: { requested: ['restart-ssh'], executed: ['restart-ssh'] },
				},
			],
			aborted: false,
			preflightFailed: false,
			durationMs: 0,
			slowestSteps: expect.any(Array),
		});
	});

	it('every event carries the run id and a fixed timestamp', async () => {
		const { events } = await runTasks({ tasks: [checkTask] });

		expect(new Set(events.map((event) => event.runId))).toEqual(new Set(['run-1']));
		expect(new Set(events.map((event) => event.timestamp)).size).toBe(1);
	});

	it('resolves connections lazily with RunContext and passes them to the transport factory', async () => {
		const validated = validateConfig(defineConfig({
			hosts: [web1, web2],
			modules: [defineModule({ name: 'base', hosts: allHosts, tasks: [checkTask] })],
		}));
		const connections: unknown[] = [];
		const handle = startRun(createPlan(validated, { selectors: ['base'] }), {
			config: validated,
			mode: { ...TestRunMode, bootstrap: true },
			interaction: nonInteractive(),
			clock: createFakeClock(),
			runtime: createFakeRuntime({
				remote: ({ connection }) => {
					connections.push(connection);

					return createFakeTransport();
				},
			}),
		});

		await handle.getResult();

		expect(connections).toEqual([
			{ name: 'web1', host: '10.0.0.1', port: 22, user: 'root' },
			{ name: 'web2', host: '10.0.0.2', user: 'root', jumpHost: { name: 'web1', host: '10.0.0.1', port: 2222, user: 'root' } },
		]);
	});

	it('ctx.host.connection is the regular connection, also when `--bootstrap` connects with another one', async () => {
		const seen: unknown[] = [];
		const readConnection = defineTask({
			name: 'read-connection',
			run: async (ctx) => {
				seen.push([ctx.host.connection, ctx.host.bootstrapConnection, connection(ctx).current()]);

				return Promise.resolve();
			},
		});

		await runTasks({ tasks: [readConnection], mode: { bootstrap: true } });

		expect(seen).toEqual([
			[
				{ host: '10.0.0.1', port: 2222, user: 'root', become: false },
				{ host: '10.0.0.1', port: 22, user: 'root', become: false },
				'bootstrap',
			],
			// without its own `bootstrapConnection` a host connects with the regular one
			[{ host: '10.0.0.2', port: 22, user: 'root', become: false }, undefined, 'regular'],
		]);
	});

	it('--bootstrap: a bootstrap connection that is not established falls back to the regular one for the rest of the run', async () => {
		const refused = { exitCode: 255, stderr: 'ssh: connect to host 10.0.0.1 port 22: Connection refused\n' };
		const bootstrap = createFakeTransport().on(() => true, refused);
		const regular = createFakeTransport();
		const echo = defineTask({
			name: 'echo',
			run: async (ctx) => {
				await remote(ctx)`echo hello`;
			},
		});
		const validated = validateConfig(defineConfig({
			hosts: [web1],
			modules: [defineModule({ name: 'base', hosts: allHosts, tasks: [echo] })],
		}));
		const events: RunEvent[] = [];
		const handle = startRun(createPlan(validated, { selectors: ['base'] }), {
			config: validated,
			mode: { ...TestRunMode, bootstrap: true },
			interaction: nonInteractive(),
			clock: createFakeClock(),
			runtime: createFakeRuntime({ remote: ({ connection }) => (connection.port === 22 ? bootstrap : regular) }),
		});

		handle.subscribe((event) => events.push(event));

		const result = await handle.getResult();

		expect(result.hosts).toMatchObject([{ name: 'web1', status: 'changed' }]);
		expect(bootstrap.scripts()).toEqual(['true']);
		expect(regular.scripts()).toEqual(['true', 'echo hello']);
		expect(events.filter((event) => event.type === 'host.reconnected')).toMatchObject([{
			hostName: 'web1',
			from: { host: '10.0.0.1', port: 22, user: 'root' },
			to: { host: '10.0.0.1', port: 2222, user: 'root' },
			reason: 'fallback',
		}]);
		expect(bootstrap.isClosed() && regular.isClosed()).toBe(true);
	});

	it('passes connectTimeout of the host to the transport factory in milliseconds', async () => {
		const slow = defineHost({ name: 'slow', connection: { host: '10.0.0.9', connectTimeout: '30s' } });
		const validated = validateConfig(defineConfig({
			hosts: [slow],
			modules: [defineModule({ name: 'base', hosts: allHosts, tasks: [checkTask] })],
		}));
		const connections: unknown[] = [];
		const handle = startRun(createPlan(validated, { selectors: ['base'] }), {
			config: validated,
			mode: TestRunMode,
			interaction: nonInteractive(),
			clock: createFakeClock(),
			runtime: createFakeRuntime({
				remote: ({ connection }) => {
					connections.push(connection);

					return createFakeTransport();
				},
			}),
		});

		await handle.getResult();

		expect(connections).toEqual([{ name: 'slow', host: '10.0.0.9', connectTimeoutMs: 30_000 }]);
	});

	it('become: passed to the transport; sudo asking for a password fails the host with a NOPASSWD hint', async () => {
		const edge = defineHost({ name: 'edge', connection: { host: '192.168.1.10', user: 'deploy', become: true } });
		const validated = validateConfig(defineConfig({
			hosts: [edge],
			modules: [defineModule({ name: 'base', hosts: allHosts, tasks: [checkTask] })],
		}));
		const connections: unknown[] = [];
		const handle = startRun(createPlan(validated, { selectors: ['base'] }), {
			config: validated,
			mode: TestRunMode,
			interaction: nonInteractive(),
			clock: createFakeClock(),
			runtime: createFakeRuntime({
				remote: ({ connection }) => {
					connections.push(connection);

					return createFakeTransport().on(/^true$/, { exitCode: 1, stderr: 'sudo: a password is required' });
				},
			}),
		});

		const result = await handle.getResult();

		expect(connections).toEqual([{ name: 'edge', host: '192.168.1.10', user: 'deploy', become: true }]);
		expect(result.hosts[0].error).toMatchObject({
			code: 'core.connection.failed',
			details: { hostName: 'edge', stderr: 'sudo: a password is required', sudoPassword: true },
		});
	});

	it('the run starts on the next tick, so a listener added right away gets run.created', async () => {
		const validated = validateConfig(defineConfig({
			hosts: [web1],
			modules: [defineModule({ name: 'base', hosts: allHosts, tasks: [checkTask] })],
		}));
		const handle = startRun(createPlan(validated, { selectors: ['base'] }), {
			config: validated,
			mode: TestRunMode,
			interaction: nonInteractive(),
			runtime: createFakeRuntime(),
		});
		const types: string[] = [];

		for await (const event of handle.events) {
			types.push(event.type);
		}

		expect(types.slice(0, 2)).toEqual(['run.created', 'run.started']);
		expect(types.at(-1)).toBe('run.finished');
	});

	it('a run of a loaded config file has config.loaded after run.created; the run state ignores it', async () => {
		const validated = validateConfig(defineConfig({
			hosts: [web1],
			modules: [defineModule({ name: 'base', hosts: allHosts, tasks: [checkTask] })],
		}));
		const configLoad = { path: '/repo/my-servers/taskop.config.ts', loader: 'node', durationMs: 170 } as const;
		const handle = startRun(createPlan(validated, { selectors: ['base'] }), {
			config: validated,
			configLoad,
			mode: TestRunMode,
			interaction: nonInteractive(),
			runtime: createFakeRuntime(),
		});
		const events: RunEvent[] = [];

		for await (const event of handle.events) {
			events.push(event);
		}

		const state = createRunState();

		expect(events.slice(0, 3).map((event) => event.type)).toEqual(['run.created', 'config.loaded', 'run.started']);
		expect(events[1]).toMatchObject(configLoad);
		expect(reduceRunState(state, events[1])).toBe(state);
	});

	it('iterating events of a finished run is an error instead of waiting forever', async () => {
		const validated = validateConfig(defineConfig({
			hosts: [web1],
			modules: [defineModule({ name: 'base', hosts: allHosts, tasks: [checkTask] })],
		}));
		const handle = startRun(createPlan(validated, { selectors: ['base'] }), {
			config: validated,
			mode: TestRunMode,
			interaction: nonInteractive(),
			runId: 'run-1',
			runtime: createFakeRuntime(),
		});

		await handle.getResult();

		expect(() => handle.events[Symbol.asyncIterator]()).toThrow(RunFinishedError);
		expect(() => handle.events[Symbol.asyncIterator]())
			.toThrow(expect.objectContaining({ code: 'core.run.finished', details: { runId: 'run-1' } }));
	});

	it('a plan with errors is rejected: run.created, run.rejected, and getResult rejects with PlanError', async () => {
		const validated = validateConfig(defineConfig({ hosts: [web1], modules: [] }));
		const localTransport = createFakeTransport();
		const handle = startRun(createPlan(validated, { selectors: [] }), {
			config: validated,
			mode: TestRunMode,
			interaction: nonInteractive(),
			runtime: createFakeRuntime({ local: localTransport }),
		});
		const events: RunEvent[] = [];

		handle.subscribe((event) => {
			events.push(event);
		});

		await expect(handle.getResult()).rejects.toBeInstanceOf(PlanError);
		expect(events.map((event) => event.type)).toEqual(['run.created', 'run.rejected']);
		expect(events[1]).toMatchObject({
			request: { kind: 'run', selection: { selectors: [] } },
			errors: [{ code: 'core.plan.no-selectors', params: {} }],
		});
		expect(localTransport.isClosed()).toBe(true);
		expect(() => handle.events[Symbol.asyncIterator]()).toThrow(RunFinishedError);
	});

	it('the events start with run.created, then run.started with the request', async () => {
		const validated = validateConfig(defineConfig({
			hosts: [web1],
			modules: [defineModule({ name: 'base', hosts: allHosts, tasks: [checkTask] })],
		}));
		const handle = startRun(createPlan(validated, { selectors: ['base'] }), {
			config: validated,
			mode: TestRunMode,
			interaction: nonInteractive(),
			request: { kind: 'exec', exec: { command: 'uptime', hosts: ['web1'] } },
			runtime: createFakeRuntime(),
		});
		const events: RunEvent[] = [];

		handle.subscribe((event) => {
			events.push(event);
		});
		await handle.getResult();

		expect(events.slice(0, 2).map((event) => event.type)).toEqual(['run.created', 'run.started']);
		expect(events[1]).toMatchObject({ request: { kind: 'exec', exec: { command: 'uptime' } } });
	});

	describe('errors', () => {
		it('a failed task stops its host, the other host goes on', async () => {
			const web1Transport = createFakeTransport().on('exit-badly', { exitCode: 2, stderr: 'boom' });
			const { events, result } = await runTasks({
				tasks: [configureTask, failingTask, checkTask],
				transports: { web1: web1Transport },
			});

			expect(timeline(events)).toEqual(expect.arrayContaining([
				'task.finished web1 base:broken failed',
				'task.skipped web1 base:check host-failed',
				'deferred.finished web1 restart-ssh skipped',
				'task.finished web2 base:broken changed',
				'task.finished web2 base:check ok',
				'deferred.finished web2 restart-ssh changed',
			]));
			expect(events.find((event) => event.type === 'task.finished' && event.status === 'failed')).toMatchObject({
				error: {
					name: 'CommandFailedError',
					code: 'core.command.failed',
					details: { stderrTail: expect.stringContaining('boom') },
				},
			});
			expect(result.hosts.map((host) => [host.name, host.status, host.error?.name])).toEqual([
				['web1', 'failed', 'CommandFailedError'],
				['web2', 'changed', undefined],
			]);
			expect(result.hosts[0].deferred).toEqual({ requested: ['restart-ssh'], executed: [] });
		});

		it('a secret in the error of a task is masked in the result as in the events', async () => {
			const leakingTask = defineTask({
				name: 'leaking',
				run: async (ctx) => {
					const password = maskSecret(ctx, 'leaked-secret-value');

					throw new Error(`bad ${password}`, { cause: new Error(`no ${password}`) });
				},
			});
			const { events, result } = await runTasks({ tasks: [leakingTask], selection: { selectors: ['base:leaking'] } });

			expect(JSON.stringify(events)).not.toContain('leaked-secret-value');
			expect(JSON.stringify(result)).not.toContain('leaked-secret-value');
			expect(result.hosts[0].error).toMatchObject({ message: 'bad ***', cause: { message: 'no ***' } });
		});

		it('--force-deferred runs deferred actions even after a failure', async () => {
			const web1Transport = createFakeTransport().on('exit-badly', { exitCode: 2 });
			const { events } = await runTasks({
				tasks: [configureTask, failingTask],
				transports: { web1: web1Transport },
				mode: { forceDeferred: true },
			});

			expect(timeline(events)).toContain('deferred.finished web1 restart-ssh changed');
		});

		it('--fail-fast stops every host after the first failure', async () => {
			const web1Transport = createFakeTransport().on('exit-badly', { exitCode: 2 });
			const { events } = await runTasks({
				tasks: [failingTask, checkTask],
				transports: { web1: web1Transport },
				mode: { failFast: true },
			});

			expect(timeline(events)).toEqual(expect.arrayContaining([
				'task.finished web1 base:broken failed',
				'task.skipped web1 base:check aborted',
				'task.skipped web2 base:broken aborted',
				'task.skipped web2 base:check aborted',
			]));
		});

		it('a host that fails to connect skips its tasks, the other host runs', async () => {
			const web1Transport = createFakeTransport().on(/^true$/, { exitCode: 255, stderr: 'Connection refused' });
			const { events, result } = await runTasks({ tasks: [checkTask], transports: { web1: web1Transport } });

			expect(timeline(events)).toEqual(expect.arrayContaining([
				'host.failed web1',
				'task.skipped web1 base:check host-failed',
				'task.finished web2 base:check ok',
			]));
			expect(result.hosts[0]).toMatchObject({
				status: 'failed',
				error: { code: 'core.connection.failed', details: { hostName: 'web1', stderr: 'Connection refused' } },
			});
		});

		it('an ignored failure does not fail the task', async () => {
			const transport = createFakeTransport().on('optional', { exitCode: 1 });
			const tolerant = defineTask({
				name: 'tolerant',
				run: async (ctx) => {
					await remote(ctx, { ignoreErrors: true })`optional`;
					await remote(ctx, { readOnly: true })`cat x`;
				},
			});
			const { result } = await runTasks({ tasks: [tolerant], selection: { hosts: ['web1'] }, transports: { web1: transport } });

			expect(result.hosts[0]).toMatchObject({ status: 'ok', counters: { ok: 1, failed: 0 } });
		});

		it('a failure inside a step with ignoreErrors is ignored too and does not fail the task', async () => {
			const transport = createFakeTransport().on('false', { exitCode: 1 });
			const tolerant = defineTask({
				name: 'tolerant',
				run: async (ctx) => {
					await ensure(ctx, {
						name: 'optional thing',
						ignoreErrors: true,
						check: async () => false,
						apply: async () => {
							await remote(ctx)`false`;
						},
					});
				},
			});
			const { result, events } = await runTasks({
				tasks: [tolerant],
				selection: { hosts: ['web1'] },
				transports: { web1: transport },
			});
			const steps = events.filter((event) => event.type === 'step.finished');

			expect(steps).toMatchObject([
				{ name: 'false', status: 'failed', ignored: true, parentStepId: 1 },
				{ name: 'optional thing', status: 'failed', ignored: true },
			]);
			expect(result.hosts[0]).toMatchObject({ status: 'ok', counters: { ok: 1, failed: 0 } });
		});

		it('the status of a task comes from its top-level steps: ensure decides, not its commands', async () => {
			const composeUp = defineTask({
				name: 'compose',
				run: async (ctx) => {
					await ensure(ctx, {
						name: 'stack is up',
						check: async () => false,
						// the command always runs, but it reported that nothing was recreated
						apply: async () => {
							await remote(ctx)`docker compose up -d`;

							return false;
						},
					});
				},
			});
			const { result, events } = await runTasks({ tasks: [composeUp], selection: { hosts: ['web1'] } });

			expect(events.filter((event) => event.type === 'step.finished')).toMatchObject([
				{ name: 'docker compose up -d', status: 'changed', parentStepId: 1 },
				{ name: 'stack is up', status: 'ok' },
			]);
			expect(timeline(events)).toContain('task.finished web1 base:compose ok');
			expect(result.hosts[0]).toMatchObject({ status: 'ok' });
		});
	});

	describe('flows', () => {
		it('runs a repeated task again under the id of the repeat, with the context of that run', async () => {
			const taskIds: string[] = [];
			const recordTask = defineTask({
				name: 'record',
				run: async (ctx) => {
					taskIds.push(ctx.taskId);
					await remote(ctx, { readOnly: true })`cat /etc/hostname`;
				},
			});
			const twice = defineFlow({ name: 'twice', hosts: web1, tasks: [recordTask, configureTask, recordTask] });
			const { events, result } = await runTasks({
				tasks: [recordTask, configureTask],
				selection: { selectors: ['@twice'] },
				config: { flows: [twice] },
			});

			expect(taskIds).toEqual(['base:record', 'base:record#2']);
			expect(timeline(events)).toEqual(expect.arrayContaining([
				'task.finished web1 base:record ok',
				'task.finished web1 base:configure changed',
				'task.finished web1 base:record#2 ok',
			]));
			expect(result.hosts.map((host) => host.name)).toEqual(['web1']);
		});
	});

	describe('dangerous tasks', () => {
		const dangerousTask = defineTask({ name: 'sshd', dangerous: 'may break ssh', run: noop });

		it('without a TTY and without --yes the task fails with a hint', async () => {
			const { events } = await runTasks({ tasks: [dangerousTask], selection: { hosts: ['web1'] }, interaction: nonInteractive() });

			expect(events.find((event) => event.type === 'task.finished')).toMatchObject({
				status: 'failed',
				error: { name: 'InteractionRequiredError', code: 'core.interaction.required' },
			});
		});

		it('asks through Interaction and skips the task when declined', async () => {
			const interaction = scriptedInteraction([{ kind: 'confirm', answer: false }]);
			const { events } = await runTasks({ tasks: [dangerousTask], selection: { hosts: ['web1'] }, interaction });

			expect(interaction.requests).toMatchObject([{
				kind: 'confirm',
				request: { context: { hostName: 'web1', taskId: 'base:sshd', reason: 'may break ssh' } },
			}]);
			// the question belongs to the task: it has started, then it is skipped as not confirmed
			expect(timeline(events)).toEqual(expect.arrayContaining([
				'task.started web1 base:sshd',
				'task.skipped web1 base:sshd declined',
			]));
			expect(events.map((event) => event.type)).toEqual(expect.arrayContaining(['interaction.requested', 'interaction.resolved']));
		});

		it('a failed confirmation comes after task.started, like any failure of the task', async () => {
			const { events } = await runTasks({ tasks: [dangerousTask], selection: { hosts: ['web1'] }, interaction: nonInteractive() });

			expect(timeline(events).filter((line) => line.includes('base:sshd'))).toEqual([
				'task.started web1 base:sshd',
				'task.finished web1 base:sshd failed',
			]);
		});

		it('--check does not ask: the task changes nothing yet', async () => {
			const interaction = scriptedInteraction([], { isInteractive: false });
			const { events } = await runTasks({
				tasks: [dangerousTask],
				selection: { hosts: ['web1'] },
				mode: { check: true },
				interaction,
			});

			expect(interaction.requests).toEqual([]);
			expect(timeline(events)).toContain('task.finished web1 base:sshd ok');
		});

		it('`!` in the selector confirms the task without asking, even without a TTY', async () => {
			const interaction = scriptedInteraction([], { isInteractive: false });
			const { events } = await runTasks({
				tasks: [dangerousTask],
				selection: { selectors: ['base:sshd!'], hosts: ['web1'] },
				interaction,
			});

			expect(interaction.requests).toEqual([]);
			expect(timeline(events)).toContain('task.finished web1 base:sshd ok');
		});

		it('the hint names both ways to confirm', async () => {
			const { events } = await runTasks({ tasks: [dangerousTask], selection: { hosts: ['web1'] }, interaction: nonInteractive() });

			expect(events.find((event) => event.type === 'task.finished')).toMatchObject({
				error: { details: { hint: { code: 'core.ask.dangerous-task-hint', params: { taskId: 'base:sshd' } } } },
			});
		});
	});

	describe('--step', () => {
		const step = { step: true };

		it('asks before every task: run, skip or abort', async () => {
			const interaction = scriptedInteraction([{ kind: 'select', answer: 'skip' }, { kind: 'select', answer: 'run' }]);
			const { events } = await runTasks({
				tasks: [configureTask, checkTask],
				selection: { hosts: ['web1'] },
				mode: step,
				interaction,
			});

			expect(interaction.requests).toMatchObject([
				{
					kind: 'select',
					request: {
						message: { code: 'core.ask.step', params: { runId: 'base:configure', hostName: 'web1' } },
						context: { taskId: 'base:configure', reason: 'step' },
					},
				},
				{ kind: 'select', request: { context: { taskId: 'base:check' } } },
			]);
			expect(timeline(events).filter((line) => line.startsWith('task.'))).toEqual([
				'task.started web1 base:configure',
				'task.skipped web1 base:configure step-skip',
				'task.started web1 base:check',
				'task.finished web1 base:check ok',
			]);
		});

		it('abort skips the rest of the run and its deferred actions, like Ctrl+C', async () => {
			const interaction = scriptedInteraction([{ kind: 'select', answer: 'run' }, { kind: 'select', answer: 'abort' }]);
			const { events, result } = await runTasks({ tasks: [configureTask, checkTask, failingTask], mode: step, interaction });

			expect(timeline(events).filter((line) => line.includes('web1'))).toEqual(expect.arrayContaining([
				'task.finished web1 base:configure changed',
				'task.skipped web1 base:check aborted',
				'task.skipped web1 base:broken aborted',
				'deferred.finished web1 restart-ssh skipped',
			]));
			expect(timeline(events)).toContain('task.skipped web2 base:configure aborted');
			expect(interaction.requests).toHaveLength(2);
			expect(result.aborted).toBe(true);
		});

		it('without a terminal the task fails with a hint instead of running silently', async () => {
			const { events } = await runTasks({
				tasks: [checkTask],
				selection: { hosts: ['web1'] },
				mode: step,
				interaction: nonInteractive({ yes: true }),
			});

			expect(events.find((event) => event.type === 'task.finished')).toMatchObject({
				status: 'failed',
				error: { name: 'InteractionRequiredError', details: { hint: { code: 'core.ask.step-hint' } } },
			});
		});
	});

	describe('functions in host vars', () => {
		it('are called once per host of the plan with RunContext; every phase sees the resolved value, secrets masked', async () => {
			const calls: string[] = [];
			const seen: unknown[] = [];
			const host = defineHost({
				name: 'web1',
				connection: { host: '10.0.0.1' },
				vars: {
					appDirectory: '/root/app',
					postgres: async (ctx) => {
						calls.push(ctx.kind);

						return Promise.resolve({ password: maskSecret(ctx, 'pg-secret-password') });
					},
				},
			});
			const unused = defineHost({ name: 'web2', connection: { host: '10.0.0.2' }, vars: { never: () => calls.push('web2') } });
			const useVars = defineTask({
				name: 'use',
				hosts: host,
				vars: { postgres: Type.Object({ password: SecretValueSchema }) },
				run: async (ctx, { postgres }) => {
					seen.push(ctx.vars);
					log(ctx).info(`password: ${postgres.password}`);
					defer(ctx, defineDeferredAction({ name: 'after', run: async (deferredCtx) => {
						seen.push(deferredCtx.vars);
					} }));
				},
			});
			const { events } = await runTasks({
				tasks: [useVars],
				config: {
					hosts: [host, unused],
					preflight: [defineCheck({ name: 'sees-vars', host: async (ctx) => {
						seen.push(ctx.vars);
					} })],
				},
			});

			expect(calls).toEqual(['run']);
			expect(seen).toEqual([
				{ appDirectory: '/root/app', postgres: { password: 'pg-secret-password' } },
				{ appDirectory: '/root/app', postgres: { password: 'pg-secret-password' } },
				{ appDirectory: '/root/app', postgres: { password: 'pg-secret-password' } },
			]);
			expect(JSON.stringify(events)).not.toContain('pg-secret-password');
			expect(events).toContainEqual(expect.objectContaining({ type: 'log', message: 'password: ***' }));
		});

		it('see the regular connection of their host, even with --bootstrap, resolved before them', async () => {
			const seen: unknown[] = [];
			const host = defineHost({
				name: 'web1',
				connection: { host: async () => Promise.resolve('10.0.0.1'), port: 2222, user: 'root' },
				bootstrapConnection: { port: 22 },
				vars: {
					privateIp: (ctx) => ctx.host.connection.host,
					seen: (ctx) => seen.push({ name: ctx.host.name, connection: ctx.host.connection }),
				},
			});
			const useVars = defineTask({
				name: 'use',
				hosts: host,
				vars: { privateIp: Type.String() },
				run: async (_, { privateIp }) => {
					seen.push(privateIp);
				},
			});

			await runTasks({ tasks: [useVars], mode: { bootstrap: true }, config: { hosts: [host] } });

			expect(seen).toEqual([
				{ name: 'web1', connection: { host: '10.0.0.1', port: 2222, user: 'root', become: false } },
				'10.0.0.1',
			]);
		});

		it('a failing var fails the host before ssh, like a failing connection', async () => {
			const host = defineHost({
				name: 'web1',
				connection: { host: '10.0.0.1' },
				vars: { token: async () => Promise.reject(new Error('client-op: key not found')) },
			});
			const transport = createFakeTransport();
			const { events } = await runTasks({ tasks: [checkTask], config: { hosts: [host] }, transports: { web1: transport } });

			expect(events.find((event) => event.type === 'host.failed')).toMatchObject({
				hostName: 'web1',
				error: { message: 'client-op: key not found' },
			});
			expect(timeline(events)).toContain('task.skipped web1 base:check host-failed');
			expect(transport.calls).toEqual([]);
		});

		it('a resolved value that does not fit the schema of a task fails the host before ssh, naming the task and the var', async () => {
			const host = defineHost({
				name: 'web1',
				connection: { host: '10.0.0.1' },
				vars: { password: () => 'not-masked', port: async () => Promise.resolve('22') },
			});
			const strict = defineTask({ name: 'strict', vars: { password: SecretValueSchema, port: Type.Number() }, run: noop });
			const transport = createFakeTransport();
			const { events } = await runTasks({ tasks: [strict], config: { hosts: [host] }, transports: { web1: transport } });

			expect(events.find((event) => event.type === 'host.failed')).toMatchObject({
				hostName: 'web1',
				error: {
					name: 'VarsValidationError',
					code: 'core.vars.validation',
					details: {
						errors: [
							{
								code: 'core.vars.invalid',
								params: {
									key: 'password',
									level: 'host',
									owner: 'base:strict',
									hostName: 'web1',
									detail: expect.stringContaining('not a SecretValue'),
								},
							},
							{
								code: 'core.vars.invalid',
								params: { key: 'port', level: 'host', owner: 'base:strict', hostName: 'web1', detail: 'must be number' },
							},
						],
					},
				},
			});
			expect(timeline(events)).toContain('task.skipped web1 base:strict host-failed');
			expect(transport.calls).toEqual([]);
		});
	});

	describe('config vars', () => {
		const configVars: VarsDefinition<VarsContext> = {
			dumpsDirectory: '/home/me/dumps',
			image: async (ctx) => {
				expectTypeOf(ctx).toEqualTypeOf<VarsContext>();

				return Promise.resolve(`postgres:${ctx.kind === 'run' ? '18' : '?'}-alpine`);
			},
			retries: 3,
		};

		const readVars = (seen: unknown[]): Task =>
			defineTask({
				name: 'read',
				run: async (ctx) => {
					seen.push(ctx.vars);
				},
			});

		it('are resolved once before connecting and read as ctx.vars in every context, host connections included', async () => {
			const seen: unknown[] = [];
			const connections: unknown[] = [];
			const host = defineHost({
				name: 'web1',
				connection: { host: (ctx) => {
					connections.push(ctx.vars);

					return '10.0.0.1';
				} },
			});
			const { events } = await runTasks({
				tasks: [readVars(seen)],
				selection: { hosts: ['web1'] },
				config: {
					hosts: [host],
					vars: configVars,
					preflight: [defineCheck({ name: 'sees-vars', run: async (ctx) => {
						seen.push(ctx.vars);
					} })],
				},
			});
			const resolved = { dumpsDirectory: '/home/me/dumps', image: 'postgres:18-alpine', retries: 3 };

			expect(connections).toEqual([resolved]);
			expect(seen).toEqual([resolved, resolved]);
			expect(timeline(events).slice(0, 2)).toEqual(['run.started', 'preflight.finished vars ok']);
		});

		it('a declared var: the default < the config < the host < --var; ctx.vars has every level, the declared ones typed', async () => {
			const seen: unknown[] = [];
			const hostVars: unknown[] = [];
			const host = defineHost({
				name: 'web1',
				connection: { host: '10.0.0.1' },
				vars: {
					image: 'postgres:17-alpine',
					backupsDirectory: (ctx) => {
						hostVars.push(ctx.vars);

						return '/root/backups';
					},
					region: 'eu',
				},
			});
			const withParameters = defineTask({
				name: 'with-parameters',
				vars: {
					retries: Type.Number({ default: 5 }),
					image: Type.String({ default: 'postgres:15-alpine' }),
					dumpsDirectory: Type.String(),
					timeout: Type.Number({ default: 30 }),
					tables: Type.Optional(Type.String()),
					database: Type.Optional(Type.String()),
				},
				run: async (ctx, vars) => {
					expectTypeOf(vars.tables).toEqualTypeOf<string | undefined>();
					seen.push(vars, ctx.vars);
				},
			});
			const other: unknown[] = [];

			await runTasks({
				tasks: [withParameters, readVars(other)],
				selection: { hosts: ['web1'] },
				config: { hosts: [host], vars: configVars },
				mode: { vars: { dumpsDirectory: './dumps', tables: 'all', timeout: '60' } },
			});

			expect(hostVars).toEqual([
				{ dumpsDirectory: './dumps', image: 'postgres:18-alpine', retries: 3, tables: 'all', timeout: '60' },
			]);
			expect(seen).toEqual([
				{ retries: 3, image: 'postgres:17-alpine', dumpsDirectory: './dumps', timeout: 60, tables: 'all' },
				{
					dumpsDirectory: './dumps',
					image: 'postgres:17-alpine',
					retries: 3,
					timeout: 60,
					tables: 'all',
					backupsDirectory: '/root/backups',
					region: 'eu',
				},
			]);
			// what another task declares stays as the levels set it: `--var` as text
			expect(other).toEqual([{
				dumpsDirectory: './dumps',
				image: 'postgres:17-alpine',
				retries: 3,
				timeout: '60',
				tables: 'all',
				backupsDirectory: '/root/backups',
				region: 'eu',
			}]);
		});

		it('a `--var` no task declares stops the run before it starts', async () => {
			await expect(runTasks({ tasks: [readVars([])], config: { vars: configVars }, mode: { vars: { dumpsDirectory: '/tmp' } } }))
				.rejects
				.toMatchObject({
					details: { errors: [{ code: 'core.vars.unknown-cli', params: { key: 'dumpsDirectory', declaredKeys: [] } }] },
				});
		});

		it('reading ctx.vars of a var the task does not declare is reported once as a debug message', async () => {
			const reading = defineTask({
				name: 'reading',
				vars: { dumpsDirectory: Type.String() },
				run: async (ctx) => {
					expect([ctx.vars.dumpsDirectory, ctx.vars.retries, ctx.vars.retries]).toEqual(['/home/me/dumps', 3, 3]);
				},
			});
			const { events } = await runTasks({ tasks: [reading], selection: { hosts: ['web1'] }, config: { vars: configVars } });

			expect(events.filter((event) => event.type === 'log')).toEqual([expect.objectContaining({
				level: 'debug',
				hostName: 'web1',
				taskId: 'base:reading',
				message: { code: 'core.log.undeclared-var', params: { key: 'retries' } },
			})]);
		});

		it('a failed var stops the run before connecting: like a failed preflight check', async () => {
			const created: string[] = [];
			const validated = validateConfig(defineConfig({
				hosts: [web1],
				modules: [defineModule({ name: 'base', hosts: allHosts, tasks: [checkTask] })],
				vars: { token: async () => Promise.reject(new Error('client-op: key not found')) },
			}));
			const handle = startRun(createPlan(validated, { selectors: ['base'] }), {
				config: validated,
				mode: TestRunMode,
				interaction: nonInteractive(),
				clock: createFakeClock(),
				runtime: createFakeRuntime({
					remote: ({ hostName }) => {
						created.push(hostName);

						return createFakeTransport();
					},
				}),
			});
			const events: RunEvent[] = [];

			handle.subscribe((event) => events.push(event));

			const result = await handle.getResult();

			expect(created).toEqual([]);
			expect(events.find((event) => event.type === 'preflight.finished')).toMatchObject({
				checkName: 'vars',
				ok: false,
				error: { message: 'client-op: key not found' },
			});
			expect(timeline(events)).toContain('task.skipped web1 base:check preflight-failed');
			expect(result).toMatchObject({ preflightFailed: true, hosts: [{ name: 'web1', status: 'skipped' }] });
		});

		it('`--var` that does not fit the schema is an error of the plan, before the run', async () => {
			const typed = defineTask({ name: 'typed', vars: { retries: Type.Number() }, run: noop });

			await expect(runTasks({ tasks: [typed], mode: { vars: { retries: 'many' } } }))
				.rejects.toMatchObject({
					code: 'core.plan.rejected',
					details: {
						errors: [{
							code: 'core.vars.invalid',
							params: { key: 'retries', level: 'cli', owner: 'base:typed', detail: 'must be number' },
						}],
					},
				});
		});

		it('`--var` of a composite type is parsed by cliVar; numbers and booleans are converted from the schema', async () => {
			const seen: unknown[] = [];
			const parsing = defineTask({
				name: 'parsing',
				vars: {
					tables: cliVar(Type.Array(Type.String()), (text) => text.split(',')),
					volumes: Type.Boolean({ default: false }),
				},
				run: async (_ctx, vars) => {
					seen.push(vars);
				},
			});

			await runTasks({
				tasks: [parsing],
				selection: { hosts: ['web1'] },
				mode: { vars: { tables: 'users,orders', volumes: 'true' } },
			});

			expect(seen).toEqual([{ tables: ['users', 'orders'], volumes: true }]);
		});

		it('a preflight check gets its declared vars as the second argument', async () => {
			const seen: unknown[] = [];
			const host = defineHost({ name: 'web1', connection: { host: '10.0.0.1' }, vars: { appDirectory: '/root/app' } });
			const check = defineCheck({
				name: 'disk',
				vars: { appDirectory: Type.String(), minimum: Type.Number({ default: 5 }) },
				host: async (_ctx, vars) => {
					seen.push(vars);
				},
			});

			await runTasks({ tasks: [checkTask], config: { hosts: [host], preflight: [check] } });

			expect(seen).toEqual([{ appDirectory: '/root/app', minimum: 5 }]);
		});
	});

	describe('preflight', () => {
		it('runs after connecting and before the first task, on the hosts of the check', async () => {
			const order: string[] = [];
			const { events } = await runTasks({
				tasks: [defineTask({ name: 'first', run: async () => {
					order.push('task');
				} })],
				selection: { hosts: ['web1'] },
				config: {
					preflight: [
						defineCheck({ name: 'secrets', run: async () => {
							order.push('run');
						} }),
						defineCheck({ name: 'disk', host: async (ctx) => {
							order.push(`host ${ctx.host.name}`);
						} }),
					],
				},
			});

			expect(order).toEqual(['run', 'host web1', 'task']);
			expect(timeline(events).slice(0, 5)).toEqual([
				'run.started',
				'host.connecting web1',
				'host.connected web1',
				'preflight.finished secrets ok',
				'preflight.finished disk web1 ok',
			]);
		});

		it('reports every failed check and runs no task', async () => {
			const { events, result } = await runTasks({
				tasks: [checkTask],
				config: {
					preflight: [
						defineCheck({ name: 'secrets', run: async () => {
							throw new Error('key not found');
						} }),
						defineCheck({ name: 'disk', host: async () => {
							throw new Error('low on disk space');
						} }),
					],
				},
			});

			expect(timeline(events)).toEqual(expect.arrayContaining([
				'preflight.finished secrets failed',
				'preflight.finished disk web1 failed',
				'preflight.finished disk web2 failed',
				'task.skipped web1 base:check preflight-failed',
				'task.skipped web2 base:check preflight-failed',
			]));
			expect(events.some((event) => event.type === 'task.started')).toBe(false);
			expect(result.preflightFailed).toBe(true);
		});

		it('a mutating command in a preflight check fails with PreflightMutationError', async () => {
			const transport = createFakeTransport();
			const { events } = await runTasks({
				tasks: [checkTask],
				selection: { hosts: ['web1'] },
				transports: { web1: transport },
				config: {
					preflight: [defineCheck({ name: 'sneaky', host: async (ctx) => {
						await remote(ctx)`rm -rf /tmp/x`;
					} })],
				},
			});

			expect(events.find((event) => event.type === 'preflight.finished'))
				.toMatchObject({ ok: false, error: { name: 'PreflightMutationError' } });
			expect(transport.scripts()).toEqual(['true']);
		});

		it('--preflight-only stops after the checks', async () => {
			const { events } = await runTasks({
				tasks: [checkTask],
				mode: { preflightOnly: true },
				config: { preflight: [defineCheck({ name: 'secrets', run: noop })] },
			});

			expect(timeline(events)).toEqual([
				'run.started',
				'host.connecting web1',
				'host.connected web1',
				'host.connecting web2',
				'host.connected web2',
				'preflight.finished secrets ok',
				'run.finished',
			]);
		});

		it('--skip-preflight runs the tasks without the checks and warns about them', async () => {
			const { events, result } = await runTasks({
				tasks: [checkTask],
				mode: { skipPreflight: true },
				config: {
					preflight: [
						defineCheck({ name: 'secrets', run: async () => {
							throw new Error('key not found');
						} }),
						defineCheck({ name: 'disk', host: async () => {
							throw new Error('low on disk space');
						} }),
					],
				},
			});

			expect(events.some((event) => event.type === 'preflight.started' && event.checkName !== 'vars')).toBe(false);
			expect(events).toContainEqual(expect.objectContaining({
				type: 'log',
				level: 'warn',
				message: { code: 'core.log.preflight-skipped', params: { checks: ['secrets', 'disk'] } },
			}));
			expect(timeline(events)).toEqual(expect.arrayContaining(['task.started web1 base:check', 'task.started web2 base:check']));
			expect(result.preflightFailed).toBe(false);
		});
	});

	describe('deferred actions', () => {
		const restartServices = defineDeferredAction({
			name: 'restart-services',
			run: async (ctx, payloads: readonly { services: string[] }[]) => {
				await remote(ctx)`docker compose restart ${payloads.flatMap((payload) => payload.services)}`;
			},
		});

		it('run once per host in the order of the first defer, with every payload in one call', async () => {
			const transport = createFakeTransport();
			const first = defineTask({
				name: 'first',
				run: async (ctx) => {
					defer(ctx, restartServices, { services: ['vector'] });
					defer(ctx, restartSsh);
				},
			});
			const second = defineTask({
				name: 'second',
				run: async (ctx) => {
					defer(ctx, restartSsh);
					defer(ctx, restartServices, { services: ['traefik'] });
				},
			});

			await runTasks({ tasks: [first, second], selection: { hosts: ['web1'] }, transports: { web1: transport } });

			expect(transport.scripts()).toEqual(['true', 'docker compose restart vector traefik', 'systemctl restart ssh']);
		});

		it('--check: deferred actions are would-change and do not run', async () => {
			const transport = createFakeTransport();
			const { events } = await runTasks({
				tasks: [configureTask],
				selection: { hosts: ['web1'] },
				transports: { web1: transport },
				mode: { check: true },
			});

			expect(timeline(events)).toContain('deferred.finished web1 restart-ssh would-change');
			expect(transport.scripts()).toEqual(['true']);
		});
	});

	describe('contexts', () => {
		it('a ctx kept after its task has finished throws ContextExpiredError', async () => {
			let kept: TaskContext | undefined;
			const keeper = defineTask({
				name: 'keeper',
				run: async (ctx) => {
					kept = ctx;
				},
			});

			await runTasks({ tasks: [keeper], selection: { hosts: ['web1'] } });

			expect(() => kept && log(kept)).toThrow(ContextExpiredError);
		});

		it('hostMemo is shared by the tasks and deferred actions of a host, but not across hosts', async () => {
			const key = Symbol('seen');
			const seen: string[] = [];
			const remember = (ctx: HostContext): void => {
				seen.push(`${ctx.host.name}:${hostMemo(ctx).getOrSet(key, () => ctx.kind)}`);
			};
			const action = defineDeferredAction({ name: 'remember', run: async (ctx) => remember(ctx) });
			const first = defineTask({
				name: 'first',
				run: async (ctx) => {
					remember(ctx);
					defer(ctx, action);
				},
			});

			await runTasks({ tasks: [first] });

			expect(seen).toEqual(['web1:task', 'web1:task', 'web2:task', 'web2:task']);
		});

		it('secrets registered in one task are masked in every later event', async () => {
			const transport = createFakeTransport().on('echo', { stdout: 'token super-secret-token' });
			const secretTask = defineTask({
				name: 'secret',
				run: async (ctx) => {
					maskSecret(ctx, 'super-secret-token');
					await remote(ctx, { readOnly: true })`echo`;
				},
			});
			const { events } = await runTasks({ tasks: [secretTask], selection: { hosts: ['web1'] }, transports: { web1: transport } });

			expect(JSON.stringify(events)).not.toContain('super-secret-token');
			expect(events.find((event) => event.type === 'command.output')).toMatchObject({ line: 'token ***' });
		});

		it('a failing listener does not break the run', async () => {
			const validated = validateConfig(defineConfig({
				hosts: [web1],
				modules: [defineModule({ name: 'base', hosts: allHosts, tasks: [checkTask] })],
			}));
			const handle = startRun(createPlan(validated, { selectors: ['base'] }), {
				config: validated,
				mode: TestRunMode,
				interaction: nonInteractive(),
				runtime: createFakeRuntime(),
			});
			const warnings: TaskopText[] = [];

			handle.subscribe(() => {
				throw new Error('listener bug');
			});
			handle.subscribe((event) => {
				if (event.type === 'log') {
					warnings.push(event.message);
				}
			});

			expect((await handle.getResult()).hosts[0].status).toBe('ok');
			expect(warnings[0]).toMatchObject({ code: 'core.log.listener-failed', params: { error: 'listener bug' } });
		});
	});

	describe('abort', () => {
		it('skips the remaining tasks with `aborted`, closes the transports and marks the result', async () => {
			const controller = new AbortController();
			const aborting = defineTask({
				name: 'aborting',
				run: async () => {
					controller.abort();
				},
			});
			const { events, result, transports } = await runTasks({ tasks: [aborting, checkTask], signal: controller.signal });

			expect(timeline(events)).toEqual(expect.arrayContaining([
				'task.finished web1 base:aborting ok',
				'task.skipped web1 base:check aborted',
				'task.skipped web2 base:aborting aborted',
				'task.skipped web2 base:check aborted',
			]));
			expect(result.aborted).toBe(true);
			expect(transports.web1.isClosed()).toBe(true);
			expect(transports.web2.isClosed()).toBe(true);
		});

		it('the signal reaches ctx.signal of the running task', async () => {
			const controller = new AbortController();
			let seen = false;
			const watcher = defineTask({
				name: 'watcher',
				run: async (ctx) => {
					controller.abort();
					seen = ctx.signal.aborted;
				},
			});

			await runTasks({ tasks: [watcher], selection: { hosts: ['web1'] }, signal: controller.signal });

			expect(seen).toBe(true);
		});

		it('Ctrl+C during a wait on ctx.signal stops the task and the run with the reason of the run', async () => {
			const controller = new AbortController();
			const reasons: unknown[] = [];
			const waiting = defineTask({
				name: 'waiting',
				run: async (ctx) => {
					setImmediate(() => controller.abort('interrupted'));
					await sleep(LongWaitMs, undefined, { signal: ctx.signal }).catch((error: unknown) => {
						reasons.push(ctx.signal.reason);
						throw error;
					});
				},
			});
			const { events, result } = await runTasks({
				tasks: [waiting, checkTask],
				selection: { hosts: ['web1'] },
				signal: controller.signal,
			});

			expect(reasons).toEqual(['interrupted']);
			expect(timeline(events)).toEqual(expect.arrayContaining([
				'task.finished web1 base:waiting failed',
				'task.skipped web1 base:check aborted',
			]));
			expect(result.aborted).toBe(true);
		});
	});

	describe('questions and the abort of the run', () => {
		// an open question stays open until its signal aborts, as a prompt of a terminal does
		const waitingInteraction = (asked: string[], onOpen: () => void): Interaction => {
			const open = async (request: InteractionRequest): Promise<never> => new Promise((_, reject) => {
				asked.push(request.context.hostName ?? '');
				// rejects with the reason of the signal as a prompt does (the contract); `AbortSignal.reason` is typed `any`
				// eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors
				request.signal?.addEventListener('abort', () => reject(request.signal?.reason));
				onOpen();
			});

			return {
				isInteractive: true,
				confirm: open,
				select: open,
				multiselect: open,
				password: open,
				text: open,
				showValues: open,
			};
		};

		it('--step: the open question closes, the queued one of another host is never shown, the tasks are aborted', async () => {
			const controller = new AbortController();
			const asked: string[] = [];
			const { events, result } = await runTasks({
				tasks: [checkTask],
				// parallel hosts: disabled until implemented
				// mode: { step: true, parallel: 2 },
				mode: { step: true },
				interaction: waitingInteraction(asked, () => setImmediate(() => controller.abort())),
				signal: controller.signal,
			});

			expect(asked).toHaveLength(1);
			expect(timeline(events)).toEqual(expect.arrayContaining([
				'task.skipped web1 base:check aborted',
				'task.skipped web2 base:check aborted',
			]));
			expect(result.aborted).toBe(true);
		});

		it('a question of a task open when the run aborts closes, the task fails with the reason of the run', async () => {
			const controller = new AbortController();
			const asking = defineTask({
				name: 'asking',
				run: async (ctx) => {
					await ask(ctx).confirm({ message: 'Go on?' });
				},
			});
			const { events, result } = await runTasks({
				tasks: [asking],
				selection: { hosts: ['web1'] },
				interaction: waitingInteraction([], () => setImmediate(() => controller.abort('interrupted'))),
				signal: controller.signal,
			});

			expect(timeline(events)).toContain('task.finished web1 base:asking failed');
			expect(result.aborted).toBe(true);
		});
	});

	describe('work a task started without await', () => {
		// `slow` ends only when its signal aborts
		const slowTransport = (): FakeTransport => {
			const transport = createFakeTransport();
			const untilAborted = async (signal: AbortSignal | undefined): Promise<CommandResult> => new Promise((resolve) => {
				const stop = (): void => resolve({ exitCode: null, stdout: '', stderr: '', stopReason: 'aborted' });

				if (signal?.aborted) {
					stop();
				}

				signal?.addEventListener('abort', stop);
			});

			return {
				...transport,
				exec: async (command, options): Promise<CommandResult> => {
					if (command.script.includes('slow')) {
						return untilAborted(options?.signal);
					}

					return transport.exec(command, options);
				},
			};
		};

		// a question stays open until its signal aborts, as a prompt of a terminal does
		const open = async (request: InteractionRequest): Promise<never> => new Promise((_, reject) => {
			// rejects with the reason of the signal as a prompt does (the contract); `AbortSignal.reason` is typed `any`
			// eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors
			request.signal?.addEventListener('abort', () => reject(request.signal?.reason));
		});
		const promptInteraction: Interaction = {
			isInteractive: true,
			confirm: open,
			select: open,
			multiselect: open,
			password: open,
			text: open,
			showValues: open,
		};

		const abandonedWarnings = (events: readonly RunEvent[]): RunEvent[] => events.filter((event) => (
			event.type === 'log' && typeof event.message === 'object' && event.message.code === 'core.context.abandoned-work'
		));

		// Node would hand the rejection to the facade's listener; here the tests hand it to `reportAbandonedWork` themselves
		it.each<[string, (ctx: TaskContext) => Promise<unknown>]>([
			['a command', async (ctx): Promise<unknown> => remote(ctx)`slow`],
			['a question', async (ctx): Promise<unknown> => ask(ctx).confirm({ message: 'Go on?' })],
		])('%s stopped at the end of a task: one warning of the task, the next task runs', async (_, leave) => {
			const reported: boolean[] = [];
			const leaving = defineTask({
				name: 'leaving',
				run: async (ctx) => {
					void leave(ctx).catch((reason: unknown) => {
						reported.push(reportAbandonedWork(reason));
					});
				},
			});
			const { events } = await runTasks({
				tasks: [leaving, checkTask],
				selection: { hosts: ['web1'] },
				transports: { web1: slowTransport() },
				interaction: promptInteraction,
			});

			expect(reported).toEqual([true]);
			expect(abandonedWarnings(events)).toMatchObject([{
				level: 'warn',
				hostName: 'web1',
				taskId: 'base:leaving',
				message: { params: { kind: 'task', hostName: 'web1', taskId: 'base:leaving' } },
			}]);
			expect(timeline(events)).toEqual(expect.arrayContaining(['task.finished web1 base:check ok']));
		});

		it('a wait on ctx.signal left by the last task: its warning still comes before run.finished', async () => {
			const leaving = defineTask({
				name: 'leaving',
				run: async (ctx) => {
					void sleep(LongWaitMs, undefined, { signal: ctx.signal }).catch((reason: unknown) => reportAbandonedWork(reason));
				},
			});
			const { events } = await runTasks({ tasks: [checkTask, leaving], selection: { hosts: ['web1'] } });
			const finishedAt = events.findIndex((event) => event.type === 'run.finished');

			expect(abandonedWarnings(events)).toMatchObject([{ taskId: 'base:leaving' }]);
			expect(events.indexOf(abandonedWarnings(events)[0])).toBeLessThan(finishedAt);
		});

		it('a rejection after the run is handled quietly: its run is closed', async () => {
			let pending: Promise<unknown> | undefined;
			const leaving = defineTask({
				name: 'leaving',
				run: async (ctx) => {
					pending = remote(ctx)`slow`.catch(async (reason: unknown) => reason);
				},
			});
			const { events } = await runTasks({ tasks: [leaving], selection: { hosts: ['web1'] }, transports: { web1: slowTransport() } });

			expect(reportAbandonedWork(await pending)).toBe(true);
			expect(abandonedWarnings(events)).toEqual([]);
		});

		it('an awaited command that fails is not abandoned work: no warning', async () => {
			const failing = defineTask({
				name: 'failing',
				run: async (ctx) => {
					await remote(ctx)`exit-badly`;
				},
			});
			const { events } = await runTasks({
				tasks: [failing],
				selection: { hosts: ['web1'] },
				transports: { web1: createFakeTransport().on('exit-badly', { exitCode: 3 }) },
			});

			expect(timeline(events)).toContain('task.finished web1 base:failing failed');
			expect(abandonedWarnings(events)).toEqual([]);
		});
	});

	describe('the own signal of a task, a check and a deferred action', () => {
		it('ctx.signal of a task is aborted when it ends, with ContextExpiredError', async () => {
			const signals: AbortSignal[] = [];
			const abortedWhileRunning: boolean[] = [];
			const watcher = defineTask({
				name: 'watcher',
				run: async (ctx) => {
					abortedWhileRunning.push(ctx.signal.aborted);
					signals.push(ctx.signal);
				},
			});
			const { result } = await runTasks({ tasks: [watcher], selection: { hosts: ['web1'] } });

			expect(result.aborted).toBe(false);
			expect(abortedWhileRunning).toEqual([false]);
			expect(signals[0].aborted).toBe(true);
			expect(signals[0].reason).toBeInstanceOf(ContextExpiredError);
			expect(signals[0].reason).toMatchObject({ details: { kind: 'task', hostName: 'web1', taskId: 'base:watcher' } });
		});

		it('the next task runs with a signal that is not aborted', async () => {
			const signals: AbortSignal[] = [];
			const seen: { readonly second: boolean; readonly first: boolean }[] = [];
			const first = defineTask({
				name: 'first',
				run: async (ctx) => {
					signals.push(ctx.signal);
				},
			});
			const second = defineTask({
				name: 'second',
				run: async (ctx) => {
					seen.push({ second: ctx.signal.aborted, first: signals[0].aborted });
				},
			});

			await runTasks({ tasks: [first, second], selection: { hosts: ['web1'] } });

			expect(seen).toEqual([{ second: false, first: true }]);
		});

		it('a wait on ctx.signal started in a task and not awaited is released when the task ends', async () => {
			let pending: Promise<unknown> | undefined;
			const leaving = defineTask({
				name: 'leaving',
				run: async (ctx) => {
					pending = sleep(LongWaitMs, undefined, { signal: ctx.signal }).catch((error: unknown) => error);
				},
			});
			const { events } = await runTasks({ tasks: [leaving], selection: { hosts: ['web1'] } });

			expect(timeline(events)).toContain('task.finished web1 base:leaving ok');
			await expect(pending).resolves.toMatchObject({ name: 'AbortError', cause: expect.any(ContextExpiredError) });
		});

		it('a command started without await and stopped by the end of the task fails with ContextExpiredError as its cause', async () => {
			let pending: Promise<unknown> | undefined;
			const transport = createFakeTransport();
			const untilAborted = async (signal: AbortSignal | undefined): Promise<CommandResult> => new Promise((resolve) => {
				const stop = (): void => resolve({ exitCode: null, stdout: '', stderr: '', stopReason: 'aborted' });

				if (signal?.aborted) {
					stop();
				}

				signal?.addEventListener('abort', stop);
			});
			// `slow` ends only when its signal aborts
			const hostTransport: FakeTransport = {
				...transport,
				exec: async (command, options) => {
					if (command.script.includes('slow')) {
						return untilAborted(options?.signal);
					}

					return transport.exec(command, options);
				},
			};
			const leaving = defineTask({
				name: 'leaving',
				run: async (ctx) => {
					pending = remote(ctx)`slow`.catch((error: unknown) => error);
				},
			});

			await runTasks({ tasks: [leaving], selection: { hosts: ['web1'] }, transports: { web1: hostTransport } });

			const error = await pending;

			expect(error).toBeInstanceOf(CommandFailedError);
			expect(error).toMatchObject({ stopReason: 'aborted', cause: expect.any(ContextExpiredError) });
		});

		it('a check on a host and a deferred action have their own signal too; a run check gets the signal of the run', async () => {
			const signals: Record<string, AbortSignal> = {};
			const action = defineDeferredAction({
				name: 'after',
				run: async (ctx) => {
					signals.deferred = ctx.signal;
				},
			});
			const deferring = defineTask({
				name: 'deferring',
				run: async (ctx) => {
					defer(ctx, action);
				},
			});

			await runTasks({
				tasks: [deferring],
				selection: { hosts: ['web1'] },
				config: {
					preflight: [
						defineCheck({ name: 'on-host', host: async (ctx) => {
							signals.preflight = ctx.signal;
						} }),
						defineCheck({ name: 'once', run: async (ctx) => {
							signals.run = ctx.signal;
						} }),
					],
				},
			});

			expect(signals.preflight.aborted).toBe(true);
			expect(signals.preflight.reason).toMatchObject({ details: { kind: 'preflight', hostName: 'web1' } });
			expect(signals.deferred.aborted).toBe(true);
			expect(signals.deferred.reason).toMatchObject({ details: { kind: 'deferred', hostName: 'web1', actionName: 'after' } });
			expect(signals.run.aborted).toBe(false);
		});
	});
});

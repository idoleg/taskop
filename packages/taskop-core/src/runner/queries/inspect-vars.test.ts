import { Type } from 'typebox';
import { describe, expect, it } from 'vitest';

import { defineConfig, defineGroup, defineHost, defineModule, defineTask, validateConfig } from '../../config/index.ts';
import { SecretValueSchema } from '../../execution/index.ts';
import { maskSecret } from '../../primitives/index.ts';
import { createFakeRuntime } from '../../services/transport/transport.fake.ts';

import type { Selection } from '../../plan/index.ts';
import { TestRunMode } from '../testing/context.fake.ts';

import { inspectVars } from './inspect-vars.ts';

const noop = async (): Promise<void> => {};

const edge = defineHost({
	name: 'edge',
	connection: { host: '10.0.0.3' },
	vars: {
		appDirectory: '/home/edge/app',
		databaseUrl: (ctx) => maskSecret(ctx, 'postgresql://edge:edge-db-password@db'),
		rules: [{ port: 80 }],
	},
});
const web1 = defineHost({
	name: 'web1',
	connection: { host: async () => Promise.resolve('10.0.0.1') },
	vars: { appDirectory: '/root/app', privateIp: (ctx) => ctx.host.connection.host },
});
const broken = defineHost({
	name: 'broken',
	connection: { host: '10.0.0.9' },
	vars: { token: (ctx) => {
		throw new Error(`access denied: ${maskSecret(ctx, 'leaked-token')}`);
	} },
});
const backup = defineTask({
	name: 'backup',
	hosts: edge,
	vars: { databaseUrl: SecretValueSchema, dumpsDirectory: Type.String(), retries: Type.Number({ default: 3 }) },
	run: noop,
});
const strict = defineTask({ name: 'strict', hosts: edge, vars: { rules: Type.Array(Type.Object({ port: Type.String() })) }, run: noop });
const directories = defineTask({ name: 'directories', hosts: [edge, web1], vars: { appDirectory: Type.String() }, run: noop });
const config = validateConfig(defineConfig({
	hosts: [web1, edge, broken],
	groups: [defineGroup({ name: 'servers', hosts: [web1, edge] })],
	modules: [
		defineModule({ name: 'postgres', tasks: [backup, strict] }),
		defineModule({ name: 'deploy', tasks: [directories] }),
	],
	vars: { dumpsDirectory: 'local/backups', image: () => 'postgres:18-alpine' },
}));

interface InspectOptions extends Partial<Selection> {
	readonly vars?: Record<string, string>;
}

const inspect = async ({ selectors = [], vars = {}, ...selection }: InspectOptions): ReturnType<typeof inspectVars> => (
	inspectVars(config, {
		selection: { selectors, ...selection },
		mode: { ...TestRunMode, vars },
		runtime: createFakeRuntime(),
	})
);

describe('inspectVars', () => {
	it('--hosts: every host of the hosts and groups in the order of the config, the config < the host < --var', async () => {
		const inspected = await inspect({ hosts: ['servers'], vars: { dumpsDirectory: '/tmp/dumps' } });

		expect(inspected.hosts.map((host) => host.hostName)).toEqual(['web1', 'edge']);
		// a host var reads the connection of its host, resolved first, as in a run
		expect(inspected.hosts[0].vars).toContainEqual({ key: 'privateIp', value: '10.0.0.1', level: 'host' });
		expect(inspected.hosts[1].vars).toEqual([
			{ key: 'dumpsDirectory', value: '/tmp/dumps', level: 'cli' },
			{ key: 'image', value: 'postgres:18-alpine', level: 'config' },
			{ key: 'appDirectory', value: '/home/edge/app', level: 'host' },
			{ key: 'databaseUrl', value: '***', level: 'host' },
			{ key: 'rules', value: '[{"port":80}]', level: 'host' },
		]);
		expect(inspected.hosts[1].tasks).toEqual([]);
	});

	it('`onHost` gets every host once it is resolved, in the order of the config, failed ones too', async () => {
		const reported: string[] = [];
		const inspected = await inspectVars(config, {
			selection: { selectors: [], hosts: ['all'] },
			mode: TestRunMode,
			runtime: createFakeRuntime(),
			onHost: (host) => reported.push(host.hostName),
		});

		expect(reported).toEqual(['web1', 'edge', 'broken']);
		expect(inspected.hosts.map((host) => host.hostName)).toEqual(reported);
	});

	it('selectors: the hosts of their plan as in taskop run, and the declared vars of the tasks on each', async () => {
		const inspected = await inspect({ selectors: ['postgres'], vars: { retries: '5' } });

		// the same error of the plan is only under its task
		expect(inspected.planErrors).toEqual([]);
		expect(inspected.hosts.map((host) => host.hostName)).toEqual(['edge']);
		expect(inspected.hosts[0].tasks).toEqual([
			{
				taskId: 'postgres:backup',
				vars: [
					{ key: 'databaseUrl', value: '***', level: 'host' },
					{ key: 'dumpsDirectory', value: 'local/backups', level: 'config' },
					{ key: 'retries', value: '5', level: 'cli' },
				],
				errors: [],
			},
			{
				taskId: 'postgres:strict',
				vars: [{ key: 'rules', value: '[{"port":80}]', level: 'host' }],
				errors: [{
					code: 'core.vars.invalid',
					params: {
						key: 'rules',
						level: 'host',
						ownerKind: 'task',
						owner: 'postgres:strict',
						hostName: 'edge',
						path: '/0/port',
						detail: 'must be string',
					},
				}],
			},
		]);
	});

	it('selectors with --hosts: their intersection', async () => {
		const inspected = await inspect({ selectors: ['deploy'], hosts: ['web1'] });

		expect(inspected.hosts.map((host) => [host.hostName, host.tasks.map((task) => task.taskId)])).toEqual([
			['web1', ['deploy:directories']],
		]);
	});

	it('the whole selection counts, as in taskop run: --start-at leaves out the tasks before it', async () => {
		const inspected = await inspect({ selectors: ['postgres'], startAt: 'postgres:strict' });

		expect(inspected.hosts[0].tasks.map((task) => task.taskId)).toEqual(['postgres:strict']);
	});

	it('neither selectors nor --hosts: every host in the order of the config', async () => {
		const inspected = await inspect({});

		expect(inspected.hosts.map((host) => host.hostName)).toEqual(['web1', 'edge', 'broken']);
		expect(inspected.planErrors).toEqual([]);
	});

	it('an unknown host or a plan with errors: errors of the selection', async () => {
		expect((await inspect({ hosts: ['web9'] })).planErrors)
			.toEqual([{ code: 'core.plan.unknown-host', params: { name: 'web9' } }]);
		expect(await inspect({ selectors: ['postgres'], vars: { typo: 'x' } }))
			.toMatchObject({ hosts: [{ hostName: 'edge' }], planErrors: [{ code: 'core.vars.unknown-cli', params: { key: 'typo' } }] });
	});

	it('a failing var function of one host is its error with secrets masked; the other hosts are shown', async () => {
		const inspected = await inspect({ hosts: ['web1', 'broken'] });

		expect(inspected.hosts).toMatchObject([
			{ hostName: 'web1', resolved: true },
			{ hostName: 'broken', resolved: false, errors: ['access denied: ***'] },
		]);
	});
});

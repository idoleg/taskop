import { describe, expect, it } from 'vitest';

import { defineCheck, defineConfig, defineHost, validateConfig } from '../../config/index.ts';
import { remote } from '../../primitives/index.ts';
import { createFakeClock } from '../../services/clock/clock.fake.ts';
import { createFakeRuntime, createFakeTransport } from '../../services/transport/transport.fake.ts';

import type { FakeTransport } from '../../services/transport/transport.fake.ts';
import { TestRunMode } from '../testing/context.fake.ts';

import { collectFromHosts } from './collect-from-hosts.ts';
import type { CollectFromHostsOptions } from './collect-from-hosts.ts';

const web1 = defineHost({ name: 'web1', connection: { host: '10.0.0.1' } });
const web2 = defineHost({ name: 'web2', connection: { host: '10.0.0.2' } });
const checked: string[] = [];
const config = validateConfig(defineConfig({
	hosts: [web1, web2],
	modules: [],
	preflight: [defineCheck({ name: 'disk', host: async (ctx) => {
		checked.push(ctx.host.name);
	} })],
}));

const options = (transports: Record<string, FakeTransport>, hosts: string[] = ['web1', 'web2']): CollectFromHostsOptions => ({
	hosts,
	mode: TestRunMode,
	clock: createFakeClock(),
	runtime: createFakeRuntime({ remote: ({ hostName }) => transports[hostName] }),
});

describe('collectFromHosts', () => {
	it('a value from every host in the order of the config, without the preflight checks of the config', async () => {
		const transports = {
			web1: createFakeTransport().on('hostname', { stdout: 'one\n' }),
			web2: createFakeTransport().on('hostname', { stdout: 'two\n' }),
		};
		const collected = await collectFromHosts(config, 'names', options(transports, ['web2', 'web1']), async (ctx) => (
			(await remote(ctx, { readOnly: true })`hostname`).stdout.trim()
		));

		expect(collected).toEqual({
			hosts: [{ hostName: 'web1', value: 'one' }, { hostName: 'web2', value: 'two' }],
			planErrors: [],
			aborted: false,
		});
		expect(checked).toEqual([]);
	});

	it('a host that fails to connect or to collect is an error of that host only', async () => {
		const transports = {
			web1: createFakeTransport().on('true', { exitCode: 255, stderr: 'Connection refused' }),
			web2: createFakeTransport(),
		};
		const collected = await collectFromHosts(config, 'broken', options(transports), async (ctx) => {
			throw new Error(`failed on ${ctx.host.name}`);
		});

		expect(collected.hosts).toEqual([
			{
				hostName: 'web1',
				error: {
					code: 'core.connection.failed',
					params: expect.objectContaining({ hostName: 'web1', stderr: 'Connection refused' }) as unknown,
				},
			},
			{ hostName: 'web2', error: 'failed on web2' },
		]);
	});

	it('`onHost` gets every host once it is done, with its value or error, before the result', async () => {
		const transports = {
			web1: createFakeTransport().on('true', { exitCode: 255, stderr: 'Connection refused' }),
			web2: createFakeTransport().on('hostname', { stdout: 'two\n' }),
		};
		const reported: unknown[] = [];
		const collected = await collectFromHosts(
			config,
			'names',
			{ ...options(transports), onHost: (host) => reported.push(host) },
			async (ctx) => (await remote(ctx, { readOnly: true })`hostname`).stdout.trim(),
		);

		expect(reported).toHaveLength(2);
		expect(reported).toEqual(expect.arrayContaining([...collected.hosts]));
	});

	it('unknown hosts are errors of the selection: nothing runs', async () => {
		const transports = { web1: createFakeTransport(), web2: createFakeTransport() };
		const collected = await collectFromHosts(config, 'names', options(transports, ['web9']), async () => 'never');

		expect(collected.planErrors).toEqual([{ code: 'core.plan.unknown-host', params: { name: 'web9' } }]);
		expect(transports.web1.calls).toEqual([]);
	});
});

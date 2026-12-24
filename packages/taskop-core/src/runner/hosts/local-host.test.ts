import { describe, expect, it } from 'vitest';

import { defineConfig, defineHost, defineTask, localHost, validateConfig } from '../../config/index.ts';
import { createPlan } from '../../plan/index.ts';
import { remote } from '../../primitives/index.ts';
import { createFakeClock } from '../../services/clock/clock.fake.ts';
import { nonInteractive } from '../../services/index.ts';
import { createFakeRuntime, createFakeTransport } from '../../services/transport/transport.fake.ts';

import type { ContextConnection } from '../../context/index.ts';
import type { RunEvent } from '../../run-model/index.ts';
import { startRun } from '../start/index.ts';
import { TestRunMode } from '../testing/context.fake.ts';

const web1 = defineHost({ name: 'web1', connection: { host: '10.0.0.1', user: 'root' }, bootstrapConnection: { port: 22 } });

describe('a task on localHost', () => {
	it('runs on the local transport, without ssh, next to a server', async () => {
		const local = createFakeTransport();
		const server = createFakeTransport();
		const remoteRequests: string[] = [];
		const connections: Record<string, ContextConnection> = {};
		const task = defineTask({
			name: 'keys',
			hosts: [localHost, web1],
			run: async (ctx) => {
				connections[ctx.host.name] = ctx.host.connection;
				await remote(ctx)`generate ${ctx.host.name}`;
			},
		});
		const config = validateConfig(defineConfig({ hosts: [web1], modules: [], tasks: [task] }));
		const events: RunEvent[] = [];
		const handle = startRun(createPlan(config, { selectors: [':keys'] }), {
			config,
			mode: { ...TestRunMode, bootstrap: true },
			interaction: nonInteractive({ yes: true }),
			clock: createFakeClock(),
			runId: 'run-1',
			runtime: createFakeRuntime({
				local,
				remote: ({ hostName }) => {
					remoteRequests.push(hostName);

					return server;
				},
			}),
		});

		handle.subscribe((event) => events.push(event));

		const result = await handle.getResult();

		expect(result.hosts.map((host) => [host.name, host.status])).toEqual([['web1', 'changed'], ['local', 'changed']]);
		expect(remoteRequests.every((hostName) => hostName === 'web1')).toBe(true);
		expect(local.scripts()).toContain('generate local');
		expect(server.scripts()).toContain('generate web1');
		expect(server.scripts()).not.toContain('generate local');
		expect(connections.local).toEqual({ host: 'localhost', port: 22, become: false });
		expect(events.some((event) => event.type === 'host.failed')).toBe(false);
	});
});

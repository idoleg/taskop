import { describe, expect, it } from 'vitest';

import { defineDeferredAction } from '../../config/index.ts';
import { createTestContext } from '../../runner/testing/context.fake.ts';

import { defer } from './defer.ts';

const noop = async (): Promise<void> => {};

const restartSsh = defineDeferredAction({ name: 'restart-ssh', run: noop });
const restartDocker = defineDeferredAction({ name: 'restart-docker', run: noop });
const restartServices = defineDeferredAction({
	name: 'restart-services',
	run: async (_, payloads: readonly { services: string[] }[]) => {
		await Promise.resolve(payloads);
	},
});

describe('defer', () => {
	it('requests an action once per host, in the order of the first request', () => {
		const { ctx, events, createContext, deferredRequests } = createTestContext({ hostName: 'web1', name: 'base:docker' });
		const sshd = createContext('task', 'base:sshd');

		defer(ctx, restartDocker);
		defer(sshd, restartSsh);
		defer(sshd, restartDocker);

		expect(deferredRequests()).toEqual([
			{ action: restartDocker, payloads: [], taskIds: ['base:docker', 'base:sshd'] },
			{ action: restartSsh, payloads: [], taskIds: ['base:sshd'] },
		]);
		expect(events).toMatchObject([
			{ type: 'deferred.requested', hostName: 'web1', taskId: 'base:docker', actionName: 'restart-docker' },
			{ type: 'deferred.requested', hostName: 'web1', taskId: 'base:sshd', actionName: 'restart-ssh' },
		]);
		expect(events).toHaveLength(2);
	});

	it('collects every payload into one request', () => {
		const { ctx, createContext, deferredRequests } = createTestContext();

		defer(ctx, restartServices, { services: ['vector'] });
		defer(createContext('task', 'stack:files'), restartServices, { services: ['traefik'] });

		expect(deferredRequests()).toMatchObject([
			{ action: restartServices, payloads: [{ services: ['vector'] }, { services: ['traefik'] }] },
		]);
	});

	it('requires a payload exactly when the action has one', () => {
		const { ctx, deferredRequests } = createTestContext();

		defer(ctx, restartServices, { services: [] });
		defer(ctx, restartSsh);
		expect(deferredRequests()).toMatchObject([
			{ action: restartServices, payloads: [{ services: [] }] },
			{ action: restartSsh, payloads: [] },
		]);
		// @ts-expect-error the payload is required
		defer(ctx, restartServices);
		// @ts-expect-error the action takes no payload
		defer(ctx, restartSsh, { services: [] });
	});
});

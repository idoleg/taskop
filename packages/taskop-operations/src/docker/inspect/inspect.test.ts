import { createFakeTransport, createTestContext } from 'taskop-core/testing';
import { dockerInspect } from 'taskop-shell';
import { matches } from 'taskop-shell/testing';
import { describe, expect, it } from 'vitest';

import { docker } from '../docker.operation.ts';

describe('docker.inspect', () => {
	it('a missing container fails the command, the others are still read; also in --check', async () => {
		const transport = createFakeTransport().on(matches(dockerInspect), {
			exitCode: 1,
			stdout: '{"Name":"/traefik","State":{"Status":"running"}}\n',
			stderr: 'error: no such object: gone\n',
		});
		const { ctx, events } = createTestContext({ transport, mode: { check: true } });

		expect(await docker(ctx).inspect(['traefik', 'gone'], { quiet: true }))
			.toEqual([{ name: 'traefik', status: 'running', health: 'none' }]);
		expect(events.filter((event) => event.type === 'command.started')).toMatchObject([{ readOnly: true }]);
	});
});

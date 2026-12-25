import { structuredPatch } from 'diff';
import { describe, expect, it } from 'vitest';

import { maxStatus } from '../../execution/index.ts';
import { createTestContext } from '../../runner/testing/context.fake.ts';
import { createFakeTransport } from '../../services/transport/transport.fake.ts';

import type { RunEvent } from '../../run-model/index.ts';
import { remote } from '../remote/index.ts';

import { ensure } from './ensure.ts';

const stepEvents = (events: readonly RunEvent[]): unknown[] =>
	events
		.filter((event) => event.type === 'step.started' || event.type === 'step.finished')
		.map((event) => (event.type === 'step.finished' ? [event.type, event.stepId, event.status] : [event.type, event.stepId]));

describe('ensure: diff and apply result', () => {
	const patch = structuredPatch('/etc/app', '/etc/app', 'old\n', 'new\n');

	it('asks for the diff only with --diff, before apply, and puts it on the step', async () => {
		const order: string[] = [];
		const { ctx, events } = createTestContext({ mode: { diff: true } });

		const result = await ensure(ctx, {
			name: 'config',
			check: async () => false,
			diff: async () => {
				order.push('diff');

				return patch;
			},
			apply: async () => {
				order.push('apply');
			},
		});

		expect(order).toEqual(['diff', 'apply']);
		expect(result).toEqual({ status: 'changed', changed: true, diff: patch });
		expect(events.at(-1)).toMatchObject({ type: 'step.finished', diff: patch });
	});

	it('does not compute the diff without --diff', async () => {
		const { ctx } = createTestContext();
		let asked = false;

		await ensure(ctx, {
			name: 'config',
			check: async () => false,
			diff: async () => {
				asked = true;

				return patch;
			},
			apply: async () => {},
		});

		expect(asked).toBe(false);
	});

	it('apply returning false means nothing had to change: ok', async () => {
		const { ctx } = createTestContext();

		const result = await ensure(ctx, { name: 'compose up', check: async () => false, apply: async () => false });

		expect(result).toEqual({ status: 'ok', changed: false });
	});
});

describe('ensure: nested steps', () => {
	it('a command inside apply is a step of its own with parentStepId of the ensure', async () => {
		const { ctx, events } = createTestContext();

		await ensure(ctx, {
			name: 'compose up',
			ignoreErrors: true,
			check: async () => false,
			apply: async () => {
				await remote(ctx)`docker compose up -d`;
			},
		});

		expect(events.filter((event) => event.type === 'step.started' || event.type === 'step.finished')).toMatchObject([
			{ type: 'step.started', stepId: 1, name: 'compose up', ignoreErrors: true },
			{ type: 'step.started', stepId: 2, parentStepId: 1, name: 'docker compose up -d' },
			{ type: 'step.finished', stepId: 2, parentStepId: 1, status: 'changed' },
			{ type: 'step.finished', stepId: 1, status: 'changed' },
		]);
		expect(events.find((event) => event.type === 'step.started' && event.stepId === 1))
			.toEqual(expect.not.objectContaining({ parentStepId: expect.anything() }));
	});

	it('concurrent steps keep their own parents', async () => {
		const { ctx, events } = createTestContext();
		const withCommand = async (name: string): Promise<unknown> =>
			ensure(ctx, {
				name,
				check: async () => false,
				apply: async () => {
					await remote(ctx)`apply ${name}`;
				},
			});

		await Promise.all([withCommand('first'), withCommand('second')]);

		const parents = Object.fromEntries(events.flatMap((event) => (
			event.type === 'step.started' ? [[event.name, event.parentStepId]] : []
		)));

		expect(parents).toEqual({ 'first': undefined, 'second': undefined, 'apply first': 1, 'apply second': 2 });
	});
});

describe('maxStatus', () => {
	it.each([
		[[], 'ok'],
		[['skipped'], 'skipped'],
		[['ok', 'skipped'], 'ok'],
		[['ok', 'would-change'], 'would-change'],
		[['would-change', 'changed', 'ok'], 'changed'],
		[['changed', 'failed'], 'failed'],
	] as const)('%j → %s', (statuses, expected) => {
		expect(maxStatus(statuses)).toBe(expected);
	});
});

describe('ensure', () => {
	it('ok when the check passes: apply is not called', async () => {
		const { ctx } = createTestContext();
		let applied = false;

		const result = await ensure(ctx, {
			name: 'docker log rotation',
			check: async () => true,
			apply: async () => {
				applied = true;
			},
		});

		expect(result).toEqual({ status: 'ok', changed: false });
		expect(applied).toBe(false);
	});

	it('changed after apply when the check fails', async () => {
		const { ctx, events } = createTestContext({ hostName: 'web1', name: 'base:docker' });
		let applied = false;

		const result = await ensure(ctx, {
			name: 'docker log rotation',
			check: async () => false,
			apply: async () => {
				applied = true;
			},
		});

		expect(result).toEqual({ status: 'changed', changed: true });
		expect(applied).toBe(true);
		expect(events).toMatchObject([
			{ type: 'step.started', hostName: 'web1', taskId: 'base:docker', stepId: 1, name: 'docker log rotation' },
			{ type: 'step.finished', stepId: 1, status: 'changed', durationMs: 0 },
		]);
	});

	it('would-change in --check: apply is never called', async () => {
		const { ctx } = createTestContext({ mode: { check: true } });
		let applied = false;

		const result = await ensure(ctx, {
			name: 'packages',
			check: async () => false,
			apply: async () => {
				applied = true;
			},
		});

		expect(result).toEqual({ status: 'would-change', changed: false });
		expect(applied).toBe(false);
	});

	it('commands inside check and apply are nested steps', async () => {
		const transport = createFakeTransport().on('grep', { exitCode: 1 });
		const { ctx, events } = createTestContext({ transport });

		await ensure(ctx, {
			name: 'rotation',
			check: async () => {
				const { exitCode } = await remote(ctx, { readOnly: true, nothrow: true })`grep -q max-size /etc/docker/daemon.json`;

				return exitCode === 0;
			},
			apply: async () => {
				await remote(ctx)`write-daemon-json`;
			},
		});

		expect(stepEvents(events)).toEqual([
			['step.started', 1],
			['step.started', 2],
			['step.finished', 2, 'ok'],
			['step.started', 3],
			['step.finished', 3, 'changed'],
			['step.finished', 1, 'changed'],
		]);
	});

	it('a failure fails the step and is rethrown', async () => {
		const { ctx, events } = createTestContext();

		await expect(ensure(ctx, {
			name: 'broken',
			check: async () => false,
			apply: async () => {
				throw new Error('apply failed');
			},
		})).rejects.toThrow('apply failed');
		expect(events.at(-1)).toMatchObject({ type: 'step.finished', status: 'failed' });
	});

	it('ignoreErrors: failed with ignored, the task continues', async () => {
		const { ctx, events } = createTestContext();

		const result = await ensure(ctx, {
			name: 'optional',
			ignoreErrors: true,
			check: async () => {
				throw new Error('check failed');
			},
			apply: async () => {},
		});

		expect(result).toEqual({ status: 'failed', ignored: true, changed: false });
		expect(events).toMatchObject([
			{ type: 'step.started' },
			{ type: 'log', level: 'warn', message: { code: 'core.log.error-ignored', params: { error: 'check failed' } } },
			{ type: 'step.finished', status: 'failed', ignored: true },
		]);
	});
});

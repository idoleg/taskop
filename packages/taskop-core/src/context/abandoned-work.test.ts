import { describe, expect, it } from 'vitest';

import type { EventSink, LogEvent } from '../services/index.ts';

import { createAbandonedWork } from './abandoned-work.ts';
import { ContextExpiredError, createStopReason } from './context-expired-error.ts';
import type { TaskContext } from './context.types.ts';

type EmittedLog = Parameters<EventSink<LogEvent>['emit']>[0];

const taskCtx = { kind: 'task', taskId: 'app:leave', host: { name: 'web1' } } as unknown as TaskContext;

const setup = (): { events: EmittedLog[]; work: ReturnType<typeof createAbandonedWork> } => {
	const events: EmittedLog[] = [];

	return { events, work: createAbandonedWork({ emit: (event) => events.push(event) }) };
};

describe('createAbandonedWork', () => {
	it('a rejection caused by the stop reason of a context is a warning of that context', () => {
		const { events, work } = setup();
		const stopped = new Error('Command on web1 was interrupted', { cause: createStopReason(taskCtx) });

		expect(work.report(stopped)).toBe(true);
		expect(events).toMatchObject([{
			type: 'log',
			level: 'warn',
			hostName: 'web1',
			taskId: 'app:leave',
			message: { code: 'core.context.abandoned-work', params: { kind: 'task', hostName: 'web1', taskId: 'app:leave' } },
		}]);
	});

	it('a call made after the end of a context and other errors are not abandoned work', () => {
		const { events, work } = setup();

		expect(work.report(new ContextExpiredError(taskCtx))).toBe(false);
		expect(work.report(new Error('boom'))).toBe(false);
		expect(events).toEqual([]);
	});

	it('after close it is handled quietly', () => {
		const { events, work } = setup();

		work.close();

		expect(work.report(createStopReason(taskCtx))).toBe(true);
		expect(events).toEqual([]);
	});

	it('one error told twice is one warning', () => {
		const { events, work } = setup();
		const stopped = createStopReason(taskCtx);

		expect(work.report(stopped)).toBe(true);
		expect(work.report(stopped)).toBe(true);
		expect(events).toHaveLength(1);
	});
});

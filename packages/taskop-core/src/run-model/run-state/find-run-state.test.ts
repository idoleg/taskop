import { describe, expect, it } from 'vitest';

import { createRunState } from './create-run-state.ts';
import { findHost, findTask } from './find-run-state.ts';
import { reduceRunState } from './reduce-run-state.ts';

describe('findHost / findTask', () => {
	const state = reduceRunState(createRunState(), {
		type: 'task.started',
		hostName: 'web1',
		taskId: 'base:packages',
		runId: 'run-1',
		timestamp: 1000,
	});

	it('finds a host and its task by name', () => {
		const host = findHost(state, 'web1');

		expect(host?.name).toBe('web1');
		expect(host && findTask(host, 'base:packages')).toMatchObject({ id: 'base:packages', status: 'running' });
	});

	it('returns undefined for unknown names', () => {
		const host = findHost(state, 'web1');

		expect(findHost(state, 'web9')).toBeUndefined();
		expect(host && findTask(host, 'base:unknown')).toBeUndefined();
	});
});

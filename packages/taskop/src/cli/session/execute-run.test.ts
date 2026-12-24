import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import type { HostResult, RunResult, StepStatus, Taskop } from 'taskop-core/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { executeRun, exitCodeFor } from './execute-run.ts';
import type { RunExecution } from './execute-run.ts';

const host = (status: StepStatus): HostResult => ({
	name: 'web1',
	status,
	counters: { 'ok': 0, 'changed': 0, 'would-change': 0, 'skipped': 0, 'failed': 0 },
	durationMs: 0,
	deferred: { requested: [], executed: [] },
});

const result = (overrides: Partial<RunResult>): RunResult => ({
	hosts: [host('changed')],
	aborted: false,
	preflightFailed: false,
	durationMs: 0,
	slowestSteps: [],
	...overrides,
});

describe('exitCodeFor', () => {
	it.each<[string, Partial<RunResult>, number]>([
		['success', {}, 0],
		['nothing to change in --check', { hosts: [host('would-change'), host('ok')] }, 0],
		['a failed host', { hosts: [host('ok'), host('failed')] }, 1],
		['a failed preflight check', { hosts: [host('skipped')], preflightFailed: true }, 1],
		['Ctrl+C wins over failures', { hosts: [host('failed')], aborted: true }, 130],
	])('%s → %d', (_, overrides, expected) => {
		expect(exitCodeFor(result(overrides))).toBe(expected);
	});
});

describe('executeRun', () => {
	let directory: string;

	beforeEach(() => {
		directory = mkdtempSync(path.join(tmpdir(), 'taskop-execute-run-'));
	});

	afterEach(() => {
		rmSync(directory, { recursive: true, force: true });
	});

	const fakeTaskop = (unsubscribe: () => void): Taskop => ({
		paths: { configDirectory: directory },
		defaults: { logDirectory: 'logs', slowThresholdMs: 10_000 },
		subscribe: () => unsubscribe,
	}) as unknown as Taskop;

	const failToStart = async (signal: AbortSignal | undefined, taskop: Taskop, start: RunExecution['start']): Promise<void> => {
		const write = (): boolean => true;
		const environment = { cwd: directory, stdout: { write }, stderr: { write }, interactive: false, signal };

		await expect(executeRun(
			environment,
			taskop,
			{
				start,
				mode: {},
				yes: false,
				verbose: false,
				slowest: false,
			},
		)).rejects.toThrow('failed to start');
	};

	it('a run that fails to start leaves no log reporter behind', async () => {
		const unsubscribe = vi.fn();

		await failToStart(undefined, fakeTaskop(unsubscribe), async () => Promise.reject(new Error('failed to start')));

		expect(unsubscribe).toHaveBeenCalledOnce();
	});

	it('Ctrl+C before the run starts: the run gets an aborted signal', async () => {
		const interrupt = new AbortController();
		const start = vi.fn<RunExecution['start']>(async () => Promise.reject(new Error('failed to start')));

		interrupt.abort();
		await failToStart(interrupt.signal, fakeTaskop(() => {}), start);

		expect(start.mock.calls[0][0].signal?.aborted).toBe(true);
	});

	it('the run has a signal of its own, not the one of the process', async () => {
		const interrupt = new AbortController();
		const start = vi.fn<RunExecution['start']>(async () => Promise.reject(new Error('failed to start')));

		await failToStart(interrupt.signal, fakeTaskop(() => {}), start);

		const runSignal = start.mock.calls[0][0].signal;

		expect(runSignal?.aborted).toBe(false);
		interrupt.abort();
		expect(runSignal?.aborted).toBe(true);
	});
});

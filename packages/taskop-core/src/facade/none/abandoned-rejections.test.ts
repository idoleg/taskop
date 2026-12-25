import { EventEmitter } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { defineConfig, defineHost, defineModule, defineTask } from '../../config/index.ts';
import { nonInteractive } from '../../services/index.ts';
import { createFakeRuntime, createFakeTransport } from '../../services/transport/transport.fake.ts';
import { parseDuration } from '../../shared/index.ts';

import type { Config } from '../../config/index.ts';
import type { RunEvent } from '../../run-model/index.ts';
import { createTaskop } from '../create-taskop.ts';
import type { RejectionTarget, UnhandledRejectionsMode } from '../taskop.types.ts';

import { listenForAbandonedRejections, processRejections, readRejectionsMode } from './abandoned-rejections.ts';

const web1 = defineHost({ name: 'web1', connection: { host: '10.0.0.1', user: 'deploy' } });

// longer than any test: only the signal ends the wait
const LongWaitMs = parseDuration('1h');

interface FakeRejections extends RejectionTarget {
	// plays Node: hands a rejection nobody handled to the listeners; what a listener throws is thrown here
	readonly reject: (reason: unknown) => void;
	readonly warned: unknown[];
	readonly failedExitCode: () => boolean;
}

const fakeRejections = (mode: UnhandledRejectionsMode = 'throw'): FakeRejections => {
	const emitter = new EventEmitter();
	const warned: unknown[] = [];
	let failed = false;

	return {
		on: (event, listener): unknown => emitter.on(event, listener),
		off: (event, listener): unknown => emitter.off(event, listener),
		listenerCount: (event): number => emitter.listenerCount(event),
		mode,
		warn: (reason): void => {
			warned.push(reason);
		},
		failExitCode: (): void => {
			failed = true;
		},
		reject: (reason): void => {
			emitter.emit('unhandledRejection', reason);
		},
		warned,
		failedExitCode: () => failed,
	};
};

// a module whose first task leaves a wait on `ctx.signal`, and whose second hands its rejection to `rejections`
const leavingModule = (name: string, rejections: FakeRejections): ReturnType<typeof defineModule> => {
	let pending: Promise<unknown> | undefined;

	return defineModule({
		name,
		hosts: web1,
		tasks: [
			defineTask({
				name: 'leave',
				run: async (ctx) => {
					pending = sleep(LongWaitMs, undefined, { signal: ctx.signal }).catch((error: unknown) => error);
				},
			}),
			defineTask({
				name: 'next',
				run: async () => {
					rejections.reject(await pending);
				},
			}),
		],
	});
};

const warnings = (events: readonly RunEvent[]): RunEvent[] => events.filter((event) => event.type === 'log' && event.level === 'warn');

describe('unhandled rejections of a session (isolation: none)', () => {
	let directory: string;

	beforeEach(() => {
		directory = mkdtempSync(path.join(tmpdir(), 'taskop-rejections-'));
	});

	afterEach(() => {
		rmSync(directory, { recursive: true, force: true });
	});

	const open = async (config: Config, rejections: FakeRejections): ReturnType<typeof createTaskop> => createTaskop({
		source: { loader: 'memory', config, directory },
		runtime: createFakeRuntime({ remote: () => createFakeTransport() }),
		clock: { kind: 'fixed', timestamp: Date.UTC(2026, 0, 1) },
		rejections,
	});

	it('a wait on ctx.signal left by a task is a warning of its own run, with runs at the same time', async () => {
		const rejections = fakeRejections();
		const config = defineConfig({ hosts: [web1], modules: [leavingModule('one', rejections), leavingModule('two', rejections)] });
		const taskop = await open(config, rejections);
		const [first, second] = await Promise.all([
			taskop.run({ selectors: ['one'] }, { interaction: nonInteractive() }),
			taskop.run({ selectors: ['two'] }, { interaction: nonInteractive() }),
		]);
		const firstEvents: RunEvent[] = [];
		const secondEvents: RunEvent[] = [];

		first.subscribe((event) => firstEvents.push(event));
		second.subscribe((event) => secondEvents.push(event));

		const results = await Promise.all([first.getResult(), second.getResult()]);

		expect(results.map((result) => result.hosts[0].status)).toEqual(['ok', 'ok']);
		expect(warnings(firstEvents)).toMatchObject([{
			hostName: 'web1',
			taskId: 'one:leave',
			message: {
				code: 'core.context.abandoned-work',
				params: { kind: 'task', taskId: 'one:leave', error: 'The operation was aborted' },
			},
		}]);
		expect(warnings(secondEvents)).toMatchObject([{ taskId: 'two:leave' }]);
	});

	it('listens from the first run to close, with one listener for every run of the session', async () => {
		const rejections = fakeRejections();
		const taskop = await open(defineConfig({ hosts: [web1], modules: [leavingModule('one', rejections)] }), rejections);

		expect(rejections.listenerCount('unhandledRejection')).toBe(0);

		await (await taskop.run({ selectors: ['one'] }, { interaction: nonInteractive() })).getResult();
		await (await taskop.run({ selectors: ['one'] }, { interaction: nonInteractive() })).getResult();

		expect(rejections.listenerCount('unhandledRejection')).toBe(1);

		await taskop.close();

		expect(rejections.listenerCount('unhandledRejection')).toBe(0);
	});

	it('two sessions share one listener: one warning, another rejection thrown once, closing one keeps it for the other', async () => {
		const rejections = fakeRejections();
		const config = defineConfig({ hosts: [web1], modules: [leavingModule('one', rejections)] });
		const first = await open(config, rejections);
		const second = await open(config, rejections);
		const events: RunEvent[] = [];

		await (await second.run({ selectors: ['one'] }, { interaction: nonInteractive() })).getResult();

		const run = await first.run({ selectors: ['one'] }, { interaction: nonInteractive() });

		run.subscribe((event) => events.push(event));
		await run.getResult();

		expect(rejections.listenerCount('unhandledRejection')).toBe(1);
		expect(warnings(events)).toHaveLength(1);
		expect(() => rejections.reject(new Error('boom'))).toThrow('boom');

		await first.close();

		expect(rejections.listenerCount('unhandledRejection')).toBe(1);
		expect(() => rejections.reject(new Error('boom'))).toThrow('boom');

		await second.close();

		expect(rejections.listenerCount('unhandledRejection')).toBe(0);
	});
});

describe('listenForAbandonedRejections: other rejections as Node treats them', () => {
	it.each<[UnhandledRejectionsMode, boolean, boolean]>([
		['throw', true, false],
		['warn-with-error-code', false, true],
		['warn', false, false],
		['strict', false, false],
		['none', false, false],
	])('%s: thrown again %s, a warning and exit code 1 %s', (mode, thrown, warned) => {
		const rejections = fakeRejections(mode);
		const stop = listenForAbandonedRejections(rejections);
		const boom = new Error('boom');
		let thrownError: unknown;

		try {
			rejections.reject(boom);
		} catch (error) {
			thrownError = error;
		}

		expect(thrownError).toBe(thrown ? boom : undefined);
		expect(rejections.warned).toEqual(warned ? [boom] : []);
		expect(rejections.failedExitCode()).toBe(warned);
		stop();
	});

	it('with a listener of someone else the rejection is theirs', () => {
		const rejections = fakeRejections();
		const stop = listenForAbandonedRejections(rejections);

		rejections.on('unhandledRejection', () => {});

		expect(() => rejections.reject(new Error('boom'))).not.toThrow();
		stop();
	});

	it('throw: a value that is not an Error is thrown as Node does, the value as its cause', () => {
		const rejections = fakeRejections();
		const stop = listenForAbandonedRejections(rejections);

		expect(() => rejections.reject('plain')).toThrow(expect.objectContaining({
			name: 'UnhandledPromiseRejection',
			code: 'ERR_UNHANDLED_REJECTION',
			cause: 'plain',
			message: expect.stringContaining('The promise rejected with the reason "\'plain\'".'),
		}));
		stop();
	});

	it('reads the mode from NODE_OPTIONS and the flags of node, in both forms; the flags win', () => {
		expect(readRejectionsMode(undefined, [])).toBe('throw');
		expect(readRejectionsMode('--unhandled-rejections=warn', [])).toBe('warn');
		expect(readRejectionsMode('--max-old-space-size=100 --unhandled-rejections warn', [])).toBe('warn');
		expect(readRejectionsMode(undefined, ['--unhandled-rejections', 'none'])).toBe('none');
		expect(readRejectionsMode('--unhandled-rejections=warn', ['--unhandled-rejections=none'])).toBe('none');
		expect(readRejectionsMode('--unhandled-rejections=nonsense', [])).toBe('throw');
	});

	it('process is one target for every session', () => {
		expect(processRejections()).toBe(processRejections());
	});
});

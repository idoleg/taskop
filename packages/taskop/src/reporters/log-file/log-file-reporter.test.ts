import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { allHosts, defineConfig, defineHost, defineModule, defineTask, log, maskSecret, remote } from 'taskop-core';
import { createTaskop, nonInteractive } from 'taskop-core/client';
import type { RunEvent, Taskop } from 'taskop-core/client';
import { createFakeRuntime, createFakeTransport, FakeClockTimestamp } from 'taskop-core/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createLogFileName } from './log-file-name.ts';
import { createLogFileReporter } from './log-file-reporter.ts';

const date = new Date(Date.UTC(2026, 9, 19, 13, 3, 35, 120));

const readEvents = (filePath: string): RunEvent[] => readFileSync(filePath, 'utf8')
	.trim()
	.split('\n')
	.map((line) => JSON.parse(line) as RunEvent);

describe('createLogFileReporter', () => {
	let directory: string;

	beforeEach(() => {
		directory = mkdtempSync(path.join(os.tmpdir(), 'taskop-logs-'));
	});

	afterEach(() => {
		rmSync(directory, { recursive: true, force: true });
	});

	const web1 = defineHost({ name: 'web1', connection: { host: '10.0.0.1' } });
	const secretTask = defineTask({
		name: 'token',
		run: async (ctx) => {
			const token = maskSecret(ctx, 'super-secret-token');

			// the secret comes back in the output: it must reach the log masked
			await remote(ctx, { input: token })`cat`;
			log(ctx).table({
				columns: [{ key: 'name', label: 'Key' }, { key: 'value', label: 'Value' }],
				rows: [{ name: 'token', value: `${token} (from 1Password)` }],
			});
			log(ctx).dump({ token });
		},
	});

	const createTestTaskop = async (): Promise<Taskop> => createTaskop({
		source: {
			loader: 'memory',
			config: defineConfig({
				hosts: [web1],
				modules: [defineModule({ name: 'base', hosts: allHosts, tasks: [secretTask] })],
			}),
		},
		clock: { kind: 'fixed', timestamp: FakeClockTimestamp },
		runtime: createFakeRuntime({ remote: () => createFakeTransport().on('cat', { stdout: 'uses super-secret-token' }) }),
	});

	const runWithLog = async (selectors: readonly string[], maxFiles?: number): Promise<{ events: RunEvent[]; filePath: string }> => {
		const taskop = await createTestTaskop();
		const events: RunEvent[] = [];

		taskop.subscribe((event) => events.push(event));

		const reporter = createLogFileReporter(taskop, { directory: path.join(directory, 'logs'), now: () => date, maxFiles });
		const run = await taskop.run({ selectors }, { interaction: nonInteractive() });

		await run.getResult();
		reporter.dispose();

		return { events, filePath: reporter.filePathOf(run.runId) ?? '' };
	};

	it('writes every event of the run as NDJSON, already masked', async () => {
		const { events, filePath } = await runWithLog(['base']);
		const written = readEvents(filePath);

		expect(written).toEqual(events);
		expect(written.slice(0, 3).map((event) => event.type)).toEqual(['run.created', 'config.loaded', 'run.started']);
		expect(written.at(-1)?.type).toBe('run.finished');
		expect(readFileSync(filePath, 'utf8')).not.toContain('super-secret-token');
		expect(readFileSync(filePath, 'utf8')).toContain('uses ***');
		// a table is kept as a structure, its cells masked like any text
		expect(written.find((event) => event.type === 'log.table')).toMatchObject({
			columns: [{ key: 'name', label: 'Key' }, { key: 'value', label: 'Value' }],
			rows: [{ name: 'token', value: '*** (from 1Password)' }],
		});
		expect(written.find((event) => event.type === 'log.dump')).toMatchObject({ value: { token: '***' } });
	});

	it('names the file by the start time and what was run', async () => {
		const { filePath } = await runWithLog(['base:token', '*:token']);

		expect(path.basename(filePath)).toBe('2026-10-19T13-03-35.120Z-base_token+_token.ndjson');
	});

	it('a file per run of a session; `exec` is named `exec`', async () => {
		const taskop = await createTestTaskop();
		const reporter = createLogFileReporter(taskop, { directory: path.join(directory, 'logs'), now: () => date });
		const first = await taskop.run({ selectors: ['base'] }, { interaction: nonInteractive() });

		await first.getResult();

		const second = await taskop.exec({ command: 'uptime', hosts: ['web1'] }, { interaction: nonInteractive() });

		await second.getResult();
		reporter.dispose();

		expect(path.basename(reporter.filePathOf(first.runId) ?? '')).toBe('2026-10-19T13-03-35.120Z-base.ndjson');
		expect(path.basename(reporter.filePathOf(second.runId) ?? '')).toBe('2026-10-19T13-03-35.120Z-exec.ndjson');
		expect(new Set(readEvents(reporter.filePathOf(first.runId) ?? '').map((event) => event.runId))).toEqual(new Set([first.runId]));
		expect(new Set(readEvents(reporter.filePathOf(second.runId) ?? '').map((event) => event.runId))).toEqual(new Set([second.runId]));
	});

	it('a rejected run gets its file too, ending with `run.rejected`', async () => {
		const taskop = await createTestTaskop();
		const reporter = createLogFileReporter(taskop, { directory: path.join(directory, 'logs'), now: () => date });
		const run = await taskop.run({ selectors: ['missing'] }, { interaction: nonInteractive() });

		await run.getResult().catch(() => {});
		reporter.dispose();

		const events = readEvents(reporter.filePathOf(run.runId) ?? '');

		expect(path.basename(reporter.filePathOf(run.runId) ?? '')).toBe('2026-10-19T13-03-35.120Z-missing.ndjson');
		expect(events.map((event) => event.type)).toEqual(['run.created', 'config.loaded', 'run.rejected']);
		// the errors are written as coded objects, rendered only by whoever reads the file
		expect(events.at(-1)).toMatchObject({
			type: 'run.rejected',
			errors: [{ code: 'core.plan.unmatched-selector', params: { selector: 'missing' } }],
		});
	});

	it.each([
		['base', '2026-10-19T13-03-35.120Z-base.ndjson'],
		['exec', '2026-10-19T13-03-35.120Z-exec.ndjson'],
		['***', '2026-10-19T13-03-35.120Z-run.ndjson'],
		['a'.repeat(100), `2026-10-19T13-03-35.120Z-${'a'.repeat(60)}.ndjson`],
	])('label %s → %s', (label, expected) => {
		expect(createLogFileName(date, label)).toBe(expected);
	});

	it('keeps only the newest files', async () => {
		const logs = path.join(directory, 'logs');
		const old = Array.from({ length: 5 }, (_, index) => `2026-01-0${index + 1}T00-00-00.000Z-base.ndjson`);

		await runWithLog(['base']);
		old.forEach((name) => writeFileSync(path.join(logs, name), ''));
		writeFileSync(path.join(logs, 'notes.txt'), '');
		await runWithLog(['base:token'], 3);

		expect(readdirSync(logs).sort()).toEqual([
			'2026-01-05T00-00-00.000Z-base.ndjson',
			'2026-10-19T13-03-35.120Z-base.ndjson',
			'2026-10-19T13-03-35.120Z-base_token.ndjson',
			'notes.txt',
		]);
	});
});

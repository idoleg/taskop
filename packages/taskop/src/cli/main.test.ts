import { execFile } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

// `main` in a child process, on the fake runtime: a test worker has resources of its own that come and go, and an
// unhandled rejection there fails the test run. Plain JS: node strips the types of the imported `.ts` itself.
const ChildScript = [
	'import { setTimeout as sleep } from \'node:timers/promises\';',
	'import { defineConfig, defineHost, defineModule, defineTask, remote } from \'taskop-core\';',
	'import { createTaskop } from \'taskop-core/client\';',
	'import { createFakeRuntime, createFakeTransport, FakeClockTimestamp } from \'taskop-core/testing\';',
	'const { mainUrl, directory, argv } = JSON.parse(process.env.TASKOP_MAIN_TEST);',
	'const { main } = await import(mainUrl);',
	'const web1 = defineHost({ name: \'web1\', connection: { host: \'10.0.0.1\', user: \'deploy\' } });',
	'const leaveTimer = () => setInterval(() => {}, 1000);',
	'const tasks = [',
	'	defineTask({ name: \'clean\', run: async () => {} }),',
	'	defineTask({ name: \'leaky\', run: async () => { leaveTimer(); } }),',
	'	defineTask({ name: \'leaky-broken\', run: async () => { leaveTimer(); throw new Error(\'broken\'); } }),',
	'	defineTask({ name: \'abandon-command\', run: async (ctx) => { void remote(ctx)`slow`; } }),',
	'	defineTask({ name: \'abandon-wait\', run: async (ctx) => { void sleep(3_600_000, undefined, { signal: ctx.signal }); } }),',
	'	defineTask({ name: \'forget-failing\', run: async (ctx) => { void remote(ctx)`broken`; await sleep(100); } }),',
	'	defineTask({ name: \'after\', run: async (ctx) => { await remote(ctx)`after`; } }),',
	'];',
	'const config = defineConfig({ hosts: [web1], modules: [defineModule({ name: \'app\', hosts: web1, tasks })] });',
	'const loader = (name) => ({ name, load: async () => ({ value: config }) });',
	// `slow` ends only when its signal aborts
	'const untilAborted = async (signal) => new Promise((resolve) => {',
	'	const stop = () => resolve({ exitCode: null, stdout: \'\', stderr: \'\', stopReason: \'aborted\' });',
	'	if (signal.aborted) { stop(); } else { signal.addEventListener(\'abort\', stop, { once: true }); }',
	'});',
	'const transport = createFakeTransport().on(\'broken\', { exitCode: 3 });',
	'const hostTransport = {',
	'	...transport,',
	'	exec: async (command, options = {}) => (',
	'		command.script.includes(\'slow\') ? untilAborted(options.signal) : transport.exec(command, options)',
	'	),',
	'};',
	'const createCliTaskop = async (options) => createTaskop({',
	'	source: options.source,',
	'	runtime: createFakeRuntime({ remote: () => hostTransport }),',
	'	clock: { kind: \'fixed\', timestamp: FakeClockTimestamp },',
	'	loadOptions: { loaders: { node: loader(\'node\'), tsx: loader(\'tsx\') } },',
	'});',
	'await main({ argv, cwd: directory, createTaskop: createCliTaskop });',
].join('\n');

// a process the check didn't end would hang on its `setInterval`: killed after this
const ChildTimeoutMs = 20_000;
// A case starts a `node` process that loads the CLI from the sources: 3–4.5 s on a CI runner, near vitest's 5 s; above
// the child's timeout so that a hung child is reported by its exit, not by vitest.
const ProcessTestTimeoutMs = 30_000;

interface ProcessResult {
	readonly exitCode: number | null;
	readonly stdout: string;
	readonly stderr: string;
}

describe('main: the taskop process', { timeout: ProcessTestTimeoutMs }, () => {
	let directory: string;

	beforeEach(() => {
		directory = mkdtempSync(path.join(tmpdir(), 'taskop-main-'));
		writeFileSync(path.join(directory, 'taskop.config.ts'), '');
	});

	afterEach(() => {
		rmSync(directory, { recursive: true, force: true });
	});

	const runProcess = async (argv: readonly string[]): Promise<ProcessResult> => new Promise((resolve) => {
		const env = {
			...process.env,
			TASKOP_MAIN_TEST: JSON.stringify({
				mainUrl: pathToFileURL(path.join(import.meta.dirname, 'main.ts')).href,
				directory,
				argv,
			}),
		};

		execFile(
			process.execPath,
			['--input-type=module', '--eval', ChildScript],
			{ cwd: path.resolve(import.meta.dirname, '../..'), env, timeout: ChildTimeoutMs },
			(error, stdout, stderr) => {
				let exitCode: number | null = 0;

				// killed by the timeout: no code
				if (error) {
					exitCode = typeof error.code === 'number' ? error.code : null;
				}

				resolve({ exitCode, stdout, stderr });
			},
		);
	});

	describe('something left after the run', () => {
		it('a task left a timer, the run succeeded: the warning and the exit with 0', async () => {
			const { exitCode, stdout, stderr } = await runProcess(['run', 'app:leaky']);

			expect(exitCode).toBe(0);
			expect(stdout).toContain('app:leaky');
			expect(stderr).toContain('The run is over, but the process is still held by Timeout: a timer or a connection');
		});

		it('a task left a timer, the run failed: the warning and the exit with 1', async () => {
			const { exitCode, stderr } = await runProcess(['run', 'app:leaky-broken']);

			expect(exitCode).toBe(1);
			expect(stderr).toContain('still held by Timeout');
		});

		it('nothing left: no warning, the process ends by itself with the code of the run', async () => {
			const { exitCode, stderr } = await runProcess(['run', 'app:clean']);

			expect(exitCode).toBe(0);
			expect(stderr).not.toContain('still held');
		});
	});

	describe('work a task started without await', () => {
		it.each([
			['a command', 'app:abandon-command', 'Command on web1 was interrupted: slow'],
			['a wait on ctx.signal', 'app:abandon-wait', 'The operation was aborted'],
		])('%s, stopped when the task ends: a warning of the run, the next task runs, the code of the run', async (_, taskId, detail) => {
			const { exitCode, stdout } = await runProcess(['run', taskId, 'app:after']);
			const logDirectory = path.join(directory, '.taskop', 'logs');
			const log = readdirSync(logDirectory).map((file) => readFileSync(path.join(logDirectory, file), 'utf8')).join('');

			expect(exitCode).toBe(0);
			expect(stdout).toContain(`Work started by the task ${taskId} on web1 without await was stopped when it ended: ${detail}`);
			expect(stdout).toContain('✓ app:after  changed');
			expect(stdout).toContain('tasks: ok=1  changed=1  skipped=0  failed=0');
			expect(log).toContain('"code":"core.context.abandoned-work"');
		});

		it('in the last task: the warning still comes before the summary', async () => {
			const { exitCode, stdout } = await runProcess(['run', 'app:after', 'app:abandon-command']);

			expect(exitCode).toBe(0);
			expect(stdout.indexOf('Work started by the task app:abandon-command on web1 without await')).toBeGreaterThan(-1);
			expect(stdout.indexOf('Work started by the task app:abandon-command')).toBeLessThan(stdout.indexOf('Summary:'));
		});

		it('a command left without await that fails on its own is not abandoned work: the process crashes as without taskop', async () => {
			const { exitCode, stdout, stderr } = await runProcess(['run', 'app:forget-failing', 'app:after']);

			expect(exitCode).not.toBe(0);
			expect(stderr).toContain('broken');
			expect(stdout).not.toContain('without await');
		});
	});
});

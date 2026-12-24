import {
	allHosts,
	createPlan,
	defer,
	defineConfig,
	defineDeferredAction,
	defineHost,
	defineModule,
	defineTask,
	ensure,
	log,
	remote,
	startRun,
	validateConfig,
} from 'taskop-core';
import type { Task } from 'taskop-core';
import { createRunState, nonInteractive } from 'taskop-core/client';
import type { RunEvent, RunEventInput, RunHandle, RunMode } from 'taskop-core/client';
import { createFakeClock, createFakeRuntime, createFakeTransport, FakeClockTimestamp, TestRunMode } from 'taskop-core/testing';
import type { FakeClock, FakeTransport } from 'taskop-core/testing';
import { raw } from 'taskop-shell';
import { describe, expect, it } from 'vitest';

import { createConsoleTheme } from '../../format/index.ts';

import { ConsoleReporterRunError } from './console-reporter-run.error.ts';
import { createConsoleReporter } from './console-reporter.ts';
import type { ConsoleReporterOptions } from './console-reporter.types.ts';
import { createConsoleRenderer } from './render/console-renderer.ts';

const web1 = defineHost({ name: 'web1', connection: { host: '10.0.0.1', port: 2222, user: 'root' } });
const web2 = defineHost({ name: 'web2', connection: { host: '10.0.0.2', user: 'root', jumpHost: web1 } });

const createOutput = (): { write: (text: string) => boolean; text: () => string } => {
	const chunks: string[] = [];

	return {
		write: (text) => chunks.push(text) > 0,
		text: () => chunks.join(''),
	};
};

interface ReportOptions {
	readonly tasks: readonly Task[];
	readonly mode?: Partial<RunMode>;
	readonly reporter?: Partial<ConsoleReporterOptions>;
	readonly transports?: (clock: FakeClock) => Record<string, FakeTransport>;
}

const report = async ({ tasks, mode, reporter, transports }: ReportOptions): Promise<string> => {
	const config = validateConfig(defineConfig({
		hosts: [web1, web2],
		modules: [defineModule({ name: 'base', hosts: allHosts, tasks })],
	}));
	const clock = createFakeClock();
	const hostTransports = transports?.(clock) ?? {};
	const output = createOutput();
	const run = startRun(
		createPlan(config, { selectors: ['base'] }),
		{
			config,
			mode: { ...TestRunMode, ...mode },
			interaction: nonInteractive({ yes: true }),
			clock,
			runId: 'run-1',
			runtime: createFakeRuntime({ remote: ({ hostName }) => hostTransports[hostName] ?? createFakeTransport() }),
		},
	);
	const reporterHandle = createConsoleReporter(run, { output, interactive: false, ...reporter });

	await run.getResult();
	reporterHandle.dispose();

	return output.text();
};

const restartSsh = defineDeferredAction({
	name: 'restart-ssh',
	run: async (ctx) => {
		await remote(ctx)`systemctl restart ssh`;
	},
});

const packagesTask = defineTask({
	name: 'packages',
	run: async (ctx) => {
		await remote(ctx, { readOnly: true })`dpkg-query -W ufw`;
		await remote(ctx)`apt-get install -y ufw`;
		await ensure(ctx, { name: 'sshd config', check: async () => false, apply: async () => {} });
		log(ctx).info('packages are in place');
		defer(ctx, restartSsh);
	},
});

const brokenTask = defineTask({
	name: 'broken',
	run: async (ctx) => {
		await remote(ctx)`exit-badly`;
	},
});

// commands take time on the fake clock, so the durations in the output are real
const slowTransport = (clock: FakeClock, failing = false): FakeTransport =>
	createFakeTransport()
		.on(
			'apt-get install',
			() => {
				clock.advance(2300);

				return { stdout: 'Reading package lists...\nDone\n', stderr: 'W: apt warning\n' };
			},
		)
		.on(
			'dpkg-query',
			() => {
				clock.advance(40);

				return { stdout: 'ufw\t0.36\n' };
			},
		)
		.on(
			'exit-badly',
			() => {
				clock.advance(12_000);

				return failing ? { exitCode: 3, stderr: 'boom\n' } : {};
			},
		);

describe('createConsoleReporter', () => {
	it('prints the plan, every task with its steps and commands, and the final report', async () => {
		const text = await report({
			tasks: [packagesTask, brokenTask],
			transports: (clock) => ({ web1: slowTransport(clock), web2: slowTransport(clock, true) }),
			reporter: { slowest: true },
		});

		expect(text).toMatchInlineSnapshot(`
			"Plan:
			  [web1] base:packages, base:broken
			  [web2] base:packages, base:broken

			[web1] connected, new connection  0ms
			[web2] connected, new connection  0ms

			[web1] ▶ base:packages
			[web1]   │ Reading package lists...
			[web1]   │ Done
			[web1]   │ W: apt warning
			[web1]   $ apt-get install -y ufw  2.3s
			[web1]   ✓ sshd config  changed  0ms
			[web1]   packages are in place
			[web1] ✓ base:packages  changed  2.3s

			[web1] ▶ base:broken
			[web1]   $ exit-badly  12.0s
			[web1] ✓ base:broken  changed  12.0s
			[web1] ▶ deferred restart-ssh
			[web1]   $ systemctl restart ssh  0ms
			[web1] ✓ deferred restart-ssh  changed  0ms
			[web1] ■ changed  14.3s

			[web2] ▶ base:packages
			[web2]   │ Reading package lists...
			[web2]   │ Done
			[web2]   │ W: apt warning
			[web2]   $ apt-get install -y ufw  2.3s
			[web2]   ✓ sshd config  changed  0ms
			[web2]   packages are in place
			[web2] ✓ base:packages  changed  2.3s

			[web2] ▶ base:broken
			[web2]   │ boom
			[web2]   $ exit-badly  12.0s exit 3
			[web2] ✗ base:broken  failed  12.0s
			[web2]   CommandFailedError: Command on web2 exited with code 3: exit-badly
			[web2]   boom
			[web2] - deferred restart-ssh  skipped  0ms
			[web2] ■ failed  14.3s

			Summary:
			  [web1] ✓ tasks: ok=0  changed=3  skipped=0  failed=0  14.3s  deferred: restart-ssh
			  [web2] ✗ tasks: ok=0  changed=1  skipped=1  failed=1  14.3s  deferred: restart-ssh (not run)
			      CommandFailedError: Command on web2 exited with code 3: exit-badly
			      boom
			Total time: 28.6s
			Slowest steps:
			  12.0s  [web1] base:broken  exit-badly
			  12.0s  [web2] base:broken  exit-badly
			  2.3s  [web1] base:packages  apt-get install -y ufw
			  2.3s  [web2] base:packages  apt-get install -y ufw
			  40ms  [web1] base:packages  dpkg-query -W ufw
			"
		`);
	});

	it('says whether the host got a new connection or the one kept by an earlier run', async () => {
		const noop = defineTask({ name: 'noop', run: async () => {} });
		const lines = (await report({
			tasks: [noop],
			transports: () => ({ web1: createFakeTransport().setKeptConnections({ host: true, jumpHosts: [] }) }),
		})).split('\n').filter((line) => line.includes('connected'));

		expect(lines).toEqual([
			'[web1] connected, connection already open  0ms',
			'[web2] connected, new connection  0ms',
		]);
	});

	it('names the jump hosts and says for each whether its connection was already open', async () => {
		const noop = defineTask({ name: 'noop', run: async () => {} });
		const throughWeb1 = createFakeTransport().setKeptConnections({ host: false, jumpHosts: [{ name: 'web1', kept: true }] });
		const throughTwo = createFakeTransport()
			.setKeptConnections({ host: true, jumpHosts: [{ name: 'bastion', kept: false }, { name: 'web1', kept: true }] });
		const lines = (await report({
			tasks: [noop],
			transports: () => ({ web1: throughTwo, web2: throughWeb1 }),
		})).split('\n').filter((line) => line.includes('connected'));

		expect(lines).toEqual([
			'[web1] connected via bastion → web1, connection already open (bastion: new, web1: already open)  0ms',
			'[web2] connected via web1, new connection (web1: already open)  0ms',
		]);
	});

	it('shows a nested step and its command one level deeper than the parent step', async () => {
		const nested = defineTask({
			name: 'compose',
			run: async (ctx) => {
				await ensure(
					ctx,
					{
						name: 'stack is up',
						check: async () => false,
						apply: async () => {
							await remote(ctx)`docker compose up -d`;
							await ensure(ctx, { name: 'network', check: async () => false, apply: async () => {} });
						},
					},
				);
			},
		});
		const lines = (await report({ tasks: [nested] })).split('\n').filter((line) => line.startsWith('[web1]'));

		expect(lines).toEqual([
			'[web1] connected, new connection  0ms',
			'[web1] ▶ base:compose',
			'[web1]     $ docker compose up -d  0ms',
			'[web1]     ✓ network  changed  0ms',
			'[web1]   ✓ stack is up  changed  0ms',
			'[web1] ✓ base:compose  changed  0ms',
			'[web1] ■ changed  0ms',
		]);
	});

	it('lists the slowest steps only with --slowest', async () => {
		const plain = await report({ tasks: [packagesTask], transports: (clock) => ({ web1: slowTransport(clock) }) });

		expect(plain).toContain('Total time:');
		expect(plain).not.toContain('Slowest steps:');
	});

	it('shows read-only commands, their output and debug logs only with --verbose', async () => {
		const quiet = await report({ tasks: [packagesTask], transports: (clock) => ({ web1: slowTransport(clock) }) });
		const verbose = await report({
			tasks: [packagesTask],
			transports: (clock) => ({ web1: slowTransport(clock) }),
			reporter: { verbose: true },
		});

		expect(quiet).not.toContain('$ dpkg-query');
		expect(quiet).not.toContain('ufw\t0.36');
		expect(verbose).toContain('[web1]   $ dpkg-query -W ufw  40ms');
		expect(verbose).toContain('[web1]   │ ufw\t0.36');
		expect(verbose).toContain('[web1] connecting to root@10.0.0.1:2222');
		expect(verbose).toContain('[web2] connecting to root@10.0.0.2 via web1');
	});

	it('a script is collapsed to its first line; with --verbose every line gets the host prefix', async () => {
		const scriptTask = defineTask({
			name: 'script',
			run: async (ctx) => {
				await remote(ctx)`${raw('\ncp a b || {\n\techo failed\n}\n')}`;
			},
		});
		const quiet = await report({ tasks: [scriptTask] });
		const verbose = await report({ tasks: [scriptTask], reporter: { verbose: true } });
		const check = await report({ tasks: [scriptTask], mode: { check: true } });

		expect(quiet).toContain('[web1]   $ cp a b || { …  0ms\n[web1] ✓ base:script');
		expect(verbose).toContain('[web1]   $ cp a b || {\n[web1]     \techo failed\n[web1]     }  0ms\n');
		expect(check).toContain('[web1]   ~ cp a b || { …  would-change  0ms\n');
	});

	it('a quiet command is shown only with --verbose or when it fails', async () => {
		const quietTask = defineTask({
			name: 'quiet',
			run: async (ctx) => {
				await ensure(
					ctx,
					{
						name: 'file /etc/app.conf',
						check: async () => false,
						apply: async () => {
							await remote(ctx, { quiet: true })`exit-badly`;
						},
					},
				);
			},
		});
		const succeeded = await report({ tasks: [quietTask], transports: (clock) => ({ web1: slowTransport(clock) }) });
		const verbose = await report({
			tasks: [quietTask],
			transports: (clock) => ({ web1: slowTransport(clock) }),
			reporter: { verbose: true },
		});
		const failed = await report({ tasks: [quietTask], transports: (clock) => ({ web1: slowTransport(clock, true) }) });

		expect(succeeded).not.toContain('exit-badly');
		expect(succeeded).toContain('[web1]   ✓ file /etc/app.conf  changed  12.0s');
		expect(verbose).toContain('[web1]     $ exit-badly  12.0s');
		expect(failed).toContain('[web1]     $ exit-badly  12.0s exit 3');
	});

	it('a named command is shown by its name, with --verbose by its text', async () => {
		const namedTask = defineTask({
			name: 'named',
			run: async (ctx) => {
				await remote(ctx, { name: 'copy a' })`cp a b`;
			},
		});

		expect(await report({ tasks: [namedTask] })).toContain('[web1]   copy a  0ms\n');
		expect(await report({ tasks: [namedTask], reporter: { verbose: true } })).toContain('[web1]   $ cp a b  0ms\n');
	});

	it('--check: commands that would change are shown as steps with `would-change`', async () => {
		const text = await report({ tasks: [packagesTask], mode: { check: true } });

		expect(text).toContain('Plan (--check):');
		expect(text).toContain('[web1]   ~ apt-get install -y ufw  would-change  0ms');
		expect(text).toContain('[web1] ~ deferred restart-ssh  would-change  0ms');
		expect(text).toContain('[web1] ~ tasks: ok=0  changed=0  would-change=2  skipped=0  failed=0  0ms  deferred: restart-ssh');
	});

	it('marks dangerous tasks in the plan and prints plan warnings', async () => {
		const dangerousTask = defineTask({
			name: 'sshd',
			dangerous: 'May break ssh',
			dependsOn: [packagesTask],
			run: async () => {},
		});
		const config = validateConfig(defineConfig({
			hosts: [web1],
			modules: [defineModule({ name: 'base', hosts: allHosts, tasks: [packagesTask, dangerousTask] })],
		}));
		const plan = createPlan(config, { selectors: ['base:sshd'] });
		const output = createOutput();
		const run = startRun(
			plan,
			{
				config,
				mode: TestRunMode,
				interaction: nonInteractive({ yes: true }),
				clock: createFakeClock(),
				runtime: createFakeRuntime(),
			},
		);
		const reporter = createConsoleReporter(run, { output, interactive: false });

		await run.getResult();
		reporter.dispose();

		expect(output.text().split('\n').slice(0, 4)).toEqual([
			'Plan:',
			'  [web1] base:sshd!',
			'  ! base:sshd — May break ssh',
			'  ⚠ `base:sshd` depends on `base:packages`, but they are not selected — add them or run with `--with-deps`',
		]);
	});
});

const at = (input: RunEventInput): RunEvent => ({ ...input, runId: 'run-1', timestamp: FakeClockTimestamp }) as RunEvent;

interface EventSource {
	readonly handle: RunHandle;
	emit: (input: RunEventInput) => void;
}

const createEventSource = (): EventSource => {
	const listeners = new Set<(event: RunEvent) => void>();

	return {
		handle: {
			runId: 'run-1',
			subscribe: (listener) => {
				listeners.add(listener);

				return (): boolean => listeners.delete(listener);
			},
			events: { [Symbol.asyncIterator]: () => ({ next: async () => ({ value: undefined, done: true }) }) },
			getResult: async () => new Promise(() => {}),
			abort: (): void => {},
		},
		emit: (input) => listeners.forEach((listener) => listener(at(input))),
	};
};

const plan = {
	selection: { selectors: ['base'] },
	tasks: [],
	hosts: [{ name: 'web1', taskIds: ['base:config'] }],
	preflight: [],
	vars: [],
	warnings: [],
	errors: [],
};

describe('createConsoleReporter events', () => {
	it('a rejected run: its warnings and errors', () => {
		const source = createEventSource();
		const output = createOutput();

		createConsoleReporter(source.handle, { output, interactive: false });
		source.emit({ type: 'run.created' });
		source.emit({
			type: 'run.rejected',
			request: { kind: 'run', selection: { selectors: ['missing'] } },
			errors: [{ code: 'core.plan.unmatched-selector', params: { selector: 'missing' } }],
			warnings: [{ code: 'core.plan.missing-dependencies', params: { taskId: 'base:sshd', missing: ['base:packages'] } }],
		});

		expect(output.text().split('\n')).toEqual([
			'⚠ `base:sshd` depends on `base:packages`, but they are not selected — add them or run with `--with-deps`',
			'The plan can\'t be run:',
			'- selector `missing` matched no task',
			'',
		]);
	});

	it('`errorOutput` takes the errors of a rejected run, `output` stays empty', () => {
		const source = createEventSource();
		const output = createOutput();
		const errorOutput = createOutput();

		createConsoleReporter(source.handle, { output, errorOutput, interactive: false });
		source.emit({ type: 'run.created' });
		source.emit({
			type: 'run.rejected',
			request: { kind: 'run', selection: { selectors: ['missing'] } },
			errors: [{ code: 'core.plan.unmatched-selector', params: { selector: 'missing' } }],
			warnings: [],
		});

		expect(output.text()).toBe('');
		expect(errorOutput.text()).toBe('The plan can\'t be run:\n- selector `missing` matched no task\n');
	});

	it('shows one run: an event of another run is an error', () => {
		const output = createOutput();
		const listeners = new Set<(event: RunEvent) => void>();

		createConsoleReporter(
			{
				subscribe: (listener) => {
					listeners.add(listener);

					return (): void => {
						listeners.delete(listener);
					};
				},
			},
			{ output, interactive: false },
		);

		const emit = (runId: string): void => listeners.forEach((listener) => listener({ ...at({ type: 'run.created' }), runId }));

		emit('run-1');

		expect(() => emit('run-2')).toThrow(ConsoleReporterRunError);
	});

	it('renders a structured diff of a step as a unified patch', () => {
		const source = createEventSource();
		const output = createOutput();

		createConsoleReporter(source.handle, { output, interactive: false });
		source.emit({
			type: 'step.finished',
			hostName: 'web1',
			taskId: 'base:config',
			stepId: 1,
			name: 'file /etc/app.conf',
			status: 'changed',
			durationMs: 15,
			diff: {
				oldFileName: '/etc/app.conf',
				newFileName: '/etc/app.conf',
				oldHeader: '',
				newHeader: '',
				hunks: [{ oldStart: 1, oldLines: 2, newStart: 1, newLines: 2, lines: [' port=1', '-debug=true', '+debug=false'] }],
			},
		});

		expect(output.text().split('\n')).toEqual([
			'[web1]   ✓ file /etc/app.conf  changed  15ms',
			'[web1]     --- /etc/app.conf',
			'[web1]     +++ /etc/app.conf',
			'[web1]     @@ -1,2 +1,2 @@',
			'[web1]      port=1',
			'[web1]     -debug=true',
			'[web1]     +debug=false',
			'',
		]);
	});

	it('renders a table of a log: the title, the header and aligned rows; a warning with its marker', () => {
		const source = createEventSource();
		const output = createOutput();
		const columns = [{ key: 'name', label: 'Name' }, { key: 'status', label: 'Status' }];
		const rows = [{ name: 'api', status: 'Up 2 hours' }, { name: 'postgres', status: 'Restarting (1) 5 seconds ago' }];

		createConsoleReporter(source.handle, { output, interactive: false });
		source.emit({ type: 'log.table', hostName: 'web1', level: 'warn', title: 'Containers', columns, rows });
		source.emit({ type: 'log.table', level: 'info', columns, rows });
		source.emit({ type: 'log.table', level: 'debug', title: 'hidden without --verbose', columns, rows });

		expect(output.text().split('\n')).toEqual([
			'[web1]   ⚠ Containers',
			'[web1]   Name      Status',
			'[web1]   api       Up 2 hours',
			'[web1]   postgres  Restarting (1) 5 seconds ago',
			'[local]   Name      Status',
			'[local]   api       Up 2 hours',
			'[local]   postgres  Restarting (1) 5 seconds ago',
			'',
		]);
	});

	it('a table in a narrow terminal fits its width with the host prefix; without a terminal — no limit', () => {
		const theme = createConsoleTheme({ colors: false, slowThresholdMs: 10_000 });
		const event = at({
			type: 'log.table',
			hostName: 'web1',
			level: 'info',
			columns: [{ key: 'name', label: 'Name' }, { key: 'status', label: 'Status' }],
			rows: [{ name: 'postgres', status: 'Restarting (1) 5 seconds ago' }],
		});
		const render = (columns: number | undefined): readonly string[] => createConsoleRenderer({
			theme,
			verbose: false,
			slowest: false,
			columns: () => columns,
		}).render(event, createRunState());

		expect(render(36)).toEqual([
			'[web1]   Name      Status',
			'[web1]   postgres  Restarting (1) 5',
			'[web1]             seconds ago',
		]);
		expect(render(36).every((line) => line.length < 36)).toBe(true);
		expect(render(undefined)).toEqual([
			'[web1]   Name      Status',
			'[web1]   postgres  Restarting (1) 5 seconds ago',
		]);
	});

	it('renders a dump like console.log, every line with the host prefix, laid out to the width of the terminal', () => {
		const theme = createConsoleTheme({ colors: false, slowThresholdMs: 10_000 });
		const value = { name: 'postgres', ports: [5432], health: { status: 'healthy', failingStreak: 0 }, image: 'postgres:16-alpine' };
		const render = (columns: number | undefined, title?: string): readonly string[] => {
			const event = at({ type: 'log.dump', hostName: 'web1', level: 'info', ...(title === undefined ? {} : { title }), value });

			return createConsoleRenderer({ theme, verbose: false, slowest: false, columns: () => columns }).render(event, createRunState());
		};

		expect(render(undefined, 'container')).toEqual([
			'[web1]   container',
			'[web1]   {',
			`[web1]     name: 'postgres',`,
			'[web1]     ports: [ 5432 ],',
			`[web1]     health: { status: 'healthy', failingStreak: 0 },`,
			`[web1]     image: 'postgres:16-alpine'`,
			'[web1]   }',
		]);
		expect(render(200)).toEqual([
			`[web1]   { name: 'postgres', ports: [ 5432 ], health: { status: 'healthy', failingStreak: 0 }, image: 'postgres:16-alpine' }`,
		]);
	});

	it('a debug dump only with --verbose', () => {
		const theme = createConsoleTheme({ colors: false, slowThresholdMs: 10_000 });
		const event = at({ type: 'log.dump', level: 'debug', value: [1, 2] });
		const render = (verbose: boolean): readonly string[] =>
			createConsoleRenderer({ theme, verbose, slowest: false }).render(event, createRunState());

		expect(render(false)).toEqual([]);
		expect(render(true)).toEqual(['[local]   [ 1, 2 ]']);
	});

	it('values: nothing when Interaction drew them, `label=value` lines without a terminal', () => {
		const theme = createConsoleTheme({ colors: false, slowThresholdMs: 10_000 });
		const render = (inTerminal: boolean): readonly string[] => {
			const event = at({
				type: 'log.values',
				hostName: 'local',
				level: 'info',
				message: 'Public key',
				values: [{ label: 'PUBLIC_KEY', value: 'public-value', secret: false }],
				inTerminal,
			});

			return createConsoleRenderer({ theme, verbose: false, slowest: false }).render(event, createRunState());
		};

		expect(render(true)).toEqual([]);
		expect(render(false)).toEqual(['[local]   Public key', '[local]   PUBLIC_KEY=public-value']);
	});

	it('prints failed preflight checks with the host and the error', () => {
		const source = createEventSource();
		const output = createOutput();

		createConsoleReporter(source.handle, { output, interactive: false });
		source.emit({
			type: 'preflight.finished',
			checkName: 'disk-space',
			hostName: 'web1',
			ok: false,
			error: { name: 'Error', message: 'less than 5 GB of free space' },
			durationMs: 30,
		});
		source.emit({ type: 'preflight.finished', checkName: 'client-op', ok: true, durationMs: 5 });

		expect(output.text()).toBe('✗ preflight disk-space [web1]: less than 5 GB of free space\n');
	});

	it('prints the reboot with its reasons and the downtime', () => {
		const source = createEventSource();
		const output = createOutput();

		createConsoleReporter(source.handle, { output, interactive: false });
		source.emit({ type: 'host.rebooting', hostName: 'web1', taskId: 'system:reboot', reasons: ['eeprom', 'new kernel'] });
		source.emit({ type: 'host.rebooted', hostName: 'web1', taskId: 'system:reboot', downtimeMs: 42_000 });

		expect(output.text().split('\n')).toEqual([
			'[web1]   ⟳ reboot: eeprom, new kernel',
			'[web1]   ⟳ the host came back after the reboot  42.0s',
			'',
		]);
	});

	it('prints a move to the regular connection, a fallback as a warning', () => {
		const source = createEventSource();
		const output = createOutput();
		const from = { host: '10.0.0.1', port: 22, user: 'root' };
		const to = { host: '10.0.0.1', port: 2222, user: 'root' };

		createConsoleReporter(source.handle, { output, interactive: false });
		source.emit({ type: 'host.reconnected', hostName: 'web1', taskId: 'base:sshd', from, to, reason: 'useRegular' });
		source.emit({ type: 'host.reconnected', hostName: 'web1', from, to, reason: 'fallback' });

		expect(output.text().split('\n')).toEqual([
			'[web1]   ⇄ switching to the regular connection root@10.0.0.1:2222',
			'[web1]   ⚠ root@10.0.0.1:22 does not answer, switching to the regular connection root@10.0.0.1:2222',
			'',
		]);
	});

	it('ignores event types it does not know', () => {
		const source = createEventSource();
		const output = createOutput();

		createConsoleReporter(source.handle, { output, interactive: false });
		source.emit({ type: 'future.event' } as unknown as RunEventInput);

		expect(output.text()).toBe('');
	});

	it('clears the spinner before a question and draws it again after the answer', () => {
		const source = createEventSource();
		const output = createOutput();

		createConsoleReporter(source.handle, { output, interactive: true, colors: false });
		source.emit({ type: 'run.started', request: { kind: 'run', selection: plan.selection }, plan, mode: TestRunMode });
		source.emit({ type: 'task.started', hostName: 'web1', taskId: 'base:config' });

		const beforeQuestion = output.text().length;

		source.emit({
			type: 'interaction.requested',
			requestId: 1,
			kind: 'confirm',
			message: 'Run it?',
			reason: 'dangerous',
			hostName: 'web1',
		});

		expect(output.text().slice(beforeQuestion)).toBe('\r\u001B[2K');

		source.emit({ type: 'interaction.resolved', requestId: 1 });

		expect(output.text().slice(beforeQuestion)).toBe('\r\u001B[2K[web1] ◒ base:config');
	});
});

describe('console theme', () => {
	it('highlights durations at the slow threshold', () => {
		const theme = createConsoleTheme({ colors: true, slowThresholdMs: 10_000 });

		expect(theme.duration(10_000)).toBe('\u001B[33m10.0s\u001B[39m');
		expect(theme.duration(9_999)).toBe('\u001B[2m9.9s\u001B[22m');
	});

	const hostsOf = (hostNames: readonly string[]): Record<string, string> => {
		const theme = createConsoleTheme({ colors: true, slowThresholdMs: 10_000 });

		theme.registerHosts(hostNames);

		return Object.fromEntries(hostNames.map((hostName) => [hostName, theme.host(hostName)]));
	};

	it('the color of a host depends on its name, not on the other hosts of the run', () => {
		expect(hostsOf(['web1', 'web2'])).toEqual({ web1: '\u001B[95m[web1]\u001B[39m', web2: '\u001B[94m[web2]\u001B[39m' });
		expect(hostsOf(['web2'])).toEqual({ web2: '\u001B[94m[web2]\u001B[39m' });
	});

	it('two hosts with the same preferred color get different ones, in any order', () => {
		const hosts = hostsOf(['db1', 'local']);

		expect(hosts.db1).not.toBe(hosts.local.replace('local', 'db1'));
		expect(hostsOf(['local', 'db1'])).toEqual(hosts);
	});

	it('every host has a color of its own while the palette lasts', () => {
		const hosts = hostsOf(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']);
		const colorCodes = Object.values(hosts).map((text) => text.slice(0, text.indexOf('[', 2)));

		expect(new Set(colorCodes).size).toBe(8);
	});
});

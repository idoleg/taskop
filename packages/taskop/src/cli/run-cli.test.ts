import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { chooseFrom, defineConfig, defineFlow, defineGroup, defineHost, defineModule, defineTask, remote } from 'taskop-core';
import type { CommandResult, Config } from 'taskop-core';
import { ConfigLoadError, createTaskop } from 'taskop-core/client';
import type { ConfigLoader, CreateTaskopOptions, LoadedUserCode, Runtime, Taskop } from 'taskop-core/client';
import { answerFacts, createFakeRuntime, createFakeTransport, FakeClockTimestamp } from 'taskop-core/testing';
import type { FakeTransport } from 'taskop-core/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { CliEnvironment } from './cli.types.ts';
import { runCli } from './run-cli.ts';

const web1 = defineHost({ name: 'web1', description: 'Gateway and apps', connection: { host: '10.0.0.1', port: 2222, user: 'root' } });
const web2 = defineHost({ name: 'web2', connection: { host: '10.0.0.2', user: 'root', jumpHost: web1 } });
const publicHosts = defineGroup({ name: 'public', hosts: [web1] });

const packagesTask = defineTask({
	name: 'packages',
	description: 'Packages',
	tags: ['apt'],
	run: async (ctx) => {
		await remote(ctx)`apt-get install -y ufw`;
	},
});
const sshdTask = defineTask({
	name: 'sshd',
	description: 'sshd config',
	hosts: publicHosts,
	dangerous: 'May break ssh',
	run: async (ctx) => {
		await remote(ctx)`systemctl reload ssh`;
	},
});
const brokenTask = defineTask({
	name: 'broken',
	run: async (ctx) => {
		await remote(ctx)`exit-badly`;
	},
});
const rebootTask = defineTask({ name: 'reboot', description: 'Reboot', run: async () => {} });
const dockerStatusTask = defineTask({
	name: 'status',
	run: async (ctx) => {
		await remote(ctx)`docker ps`;
	},
});

const SampleConfig: Config = defineConfig({
	hosts: [web1, web2],
	groups: [publicHosts],
	modules: [
		defineModule({ name: 'base', description: 'Base setup', hosts: [web1, web2], tasks: [packagesTask, sshdTask] }),
		defineModule({ name: 'broken', hosts: web2, tasks: [brokenTask] }),
		defineModule({ name: 'maintenance', tasks: [rebootTask] }),
		defineModule({ name: 'docker', hosts: chooseFrom([web1, web2]), tasks: [dockerStatusTask] }),
	],
	flows: [defineFlow({ name: 'setup-web1', description: 'Set up web1', hosts: web1, tasks: [packagesTask, sshdTask, packagesTask] })],
});

interface CliResult {
	readonly exitCode: number;
	readonly stdout: string;
	readonly stderr: string;
	readonly transports: Record<string, FakeTransport>;
}

interface CliOverrides extends Partial<CliEnvironment> {
	readonly runtime?: Partial<Runtime>;
	readonly loaders?: readonly ConfigLoader[];
}

const LoadDurationMs = 120;

const fakeLoader = (name: ConfigLoader['name']): ConfigLoader => ({ name, load: async () => ({ value: SampleConfig }) });

// every second call is the end of a load: the fake loaders take `LoadDurationMs`
const fakeLoadTimer = (): (() => number) => {
	let elapsed = -LoadDurationMs;

	return () => {
		elapsed += LoadDurationMs;

		return elapsed;
	};
};

describe('runCli', () => {
	let directory: string;

	// short and of its own: under the long temporary directory of macOS the control sockets would move to the shared
	// `/tmp/taskop-cm-<uid>` of real runs, and `taskop list`/`taskop disconnect` would see and close their connections
	// the file is only found: the fake loaders return the config in memory
	beforeEach(() => {
		directory = mkdtempSync('/tmp/taskop-cli-');
		writeFileSync(path.join(directory, 'taskop.config.ts'), '');
	});

	afterEach(() => {
		rmSync(directory, { recursive: true, force: true });
	});

	const cli = async (argv: readonly string[], overrides: CliOverrides = {}): Promise<CliResult> => {
		const stdout: string[] = [];
		const stderr: string[] = [];
		const transports: Record<string, FakeTransport> = {
			web1: createFakeTransport(),
			web2: createFakeTransport().on('exit-badly', { exitCode: 3 }),
		};
		const { runtime, loaders, ...environment } = overrides;
		const createCliTaskop = async (options: CreateTaskopOptions): Promise<Taskop> => createTaskop({
			source: options.source,
			runtime: runtime ?? createFakeRuntime({ remote: ({ hostName }) => transports[hostName] }),
			clock: { kind: 'fixed', timestamp: FakeClockTimestamp },
			loadOptions: {
				loaders: {
					node: loaders?.find(({ name }) => name === 'node') ?? fakeLoader('node'),
					tsx: loaders?.find(({ name }) => name === 'tsx') ?? fakeLoader('tsx'),
				},
				now: fakeLoadTimer(),
			},
		});
		const exitCode = await runCli(
			argv,
			{
				cwd: directory,
				stdout: { write: (text) => stdout.push(text) },
				stderr: { write: (text) => stderr.push(text) },
				interactive: false,
				createTaskop: createCliTaskop,
				...environment,
			},
		);

		return { exitCode, stdout: stdout.join(''), stderr: stderr.join(''), transports };
	};

	describe('arguments', () => {
		it('without arguments prints the help', async () => {
			const { exitCode, stdout } = await cli([]);

			expect(exitCode).toBe(0);
			expect(stdout).toContain('Usage: taskop');
			expect(stdout).toContain('exec');
		});

		it('--help exits with 0', async () => {
			expect((await cli(['run', '--help'])).exitCode).toBe(0);
		});

		it('the config is found from the current directory and loaded by node, --loader tsx chooses tsx', async () => {
			const loads: (readonly [string, string])[] = [];
			const recording = (name: ConfigLoader['name']): ConfigLoader => ({
				name,
				load: async (filePath): Promise<LoadedUserCode> => {
					loads.push([name, filePath]);

					return { value: SampleConfig };
				},
			});
			const loaders = [recording('node'), recording('tsx')];

			await cli(['list'], { loaders });
			await cli(['list', '--loader', 'tsx', '--config', 'taskop.config.ts'], { loaders });

			expect(loads).toEqual([
				['node', path.join(directory, 'taskop.config.ts')],
				['tsx', path.join(directory, 'taskop.config.ts')],
			]);
		});

		it('an unknown loader is an argument error', async () => {
			expect((await cli(['list', '--loader', 'vite'])).exitCode).toBe(2);
		});

		it.each([
			['an unknown command', ['deploy']],
			['an unknown option', ['run', 'base', '--frobnicate', '2']],
			['a missing selector', ['run']],
			['a bad timeout', ['run', 'base', '--timeout', 'soon']],
			['`exec` without --hosts', ['exec', 'uptime']],
		])('%s is an argument error: exit code 2', async (_, argv) => {
			const { exitCode, stderr } = await cli(argv);

			expect(exitCode).toBe(2);
			expect(stderr).toContain('error');
		});
	});

	describe('list', () => {
		it('hosts, groups and every task with its hosts, tags and danger', async () => {
			const { exitCode, stdout } = await cli(['list']);

			expect(exitCode).toBe(0);
			expect(stdout.split('\n')).toEqual([
				'Hosts:',
				'  web1 ........... Gateway and apps',
				'  web2 (via web1)',
				'Groups: all (web1, web2), public (web1)',
				'',
				'Tasks:',
				'  base:packages ..... Packages',
				'                      hosts: web1, web2  #apt',
				'  base:sshd ......... sshd config',
				'                      hosts: web1',
				'                      ! May break ssh',
				'  broken:broken ..... hosts: web2',
				'  maintenance:reboot  Reboot',
				'                      hosts: given at run time',
				'  docker:status ..... hosts: web1, web2 (chosen at run time)',
				'',
				'Flows:',
				'  @setup-web1 — Set up web1',
				'    hosts: web1',
				'    1. base:packages',
				'    2. base:sshd',
				'    3. base:packages#2',
				'',
			]);
		});

		it('--tree groups tasks by module', async () => {
			const { stdout } = await cli(['list', '--tree']);

			expect(stdout).toContain([
				'',
				'base — Base setup',
				'  packages  Packages',
				'            hosts: web1, web2  #apt',
				'  sshd .... sshd config',
				'            hosts: web1',
				'            ! May break ssh',
				'',
				'broken',
			].join('\n'));
		});

		it('--hosts keeps the tasks allowed there and the tasks without hosts', async () => {
			const { stdout } = await cli(['list', '--hosts', 'web2']);

			expect(stdout).toContain('base:packages');
			expect(stdout).toContain('broken:broken');
			expect(stdout).toContain('maintenance:reboot');
			expect(stdout).not.toContain('base:sshd');
			expect(stdout).not.toContain('@setup-web1');
		});

		it('an unknown host is an error', async () => {
			const { exitCode, stderr } = await cli(['list', '--hosts', 'web9']);

			expect(exitCode).toBe(2);
			expect(stderr).toContain('`web9`');
		});
	});

	// a short directory: the temporary one of macOS is too long for sockets, and the fallback is shared with real runs
	describe('connections kept after runs', () => {
		let shortDirectory: string;
		const controlCalls: string[][] = [];

		beforeEach(() => {
			shortDirectory = mkdtempSync('/tmp/taskop-');
			controlCalls.length = 0;
			writeFileSync(path.join(shortDirectory, 'taskop.config.ts'), '');
			mkdirSync(path.join(shortDirectory, '.taskop/cm'), { recursive: true });
			[`web1-${'a'.repeat(40)}`, `web2-${'b'.repeat(40)}`]
				.forEach((name) => writeFileSync(path.join(shortDirectory, '.taskop/cm', name), ''));
		});

		afterEach(() => {
			rmSync(shortDirectory, { recursive: true, force: true });
		});

		const withSockets = (): CliOverrides => ({
			cwd: shortDirectory,
			runtime: createFakeRuntime({
				runProcess: async (_, args): Promise<CommandResult> => {
					controlCalls.push([...args]);

					return Promise.resolve({ exitCode: 0, stdout: '', stderr: '' });
				},
			}),
		});

		it('taskop list shows the hosts with an open connection', async () => {
			const { stdout } = await cli(['list'], withSockets());

			expect(stdout.split('\n').slice(0, 3)).toEqual([
				'Open connections: web1, web2 (to close — taskop disconnect)',
				'',
				'Hosts:',
			]);
			expect(controlCalls.every((args) => args[1] === 'check')).toBe(true);
		});

		it('taskop disconnect closes the connections of the given hosts, without --hosts — of every host', async () => {
			const one = await cli(['disconnect', '--hosts', 'web2'], withSockets());

			expect(one).toMatchObject({ exitCode: 0, stdout: 'Connections closed: web2\n' });
			expect(controlCalls.filter((args) => args[1] === 'exit').map((args) => args.at(-1))).toEqual(['web2']);

			const all = await cli(['disconnect'], withSockets());

			expect(all.stdout).toBe('Connections closed: web1, web2\n');
		});

		it('taskop disconnect: an unknown host is an error; nothing open — said so', async () => {
			expect((await cli(['disconnect', '--hosts', 'web9'], withSockets())).exitCode).toBe(2);
			expect((await cli(['disconnect'])).stdout).toBe('No open connections\n');
		});
	});

	describe('run', () => {
		it('runs a flow: its name and its order in the plan, the repeat under its own id', async () => {
			const { exitCode, stdout } = await cli(['run', '@setup-web1!']);

			expect(exitCode).toBe(0);
			expect(stdout)
				.toContain('Plan of the flow @setup-web1:\n  Set up web1\n  [web1] base:packages, base:sshd!, base:packages#2');
			expect(stdout).toContain('base:packages#2');
		});

		it('runs the plan with the console report and writes the log next to the config', async () => {
			const { exitCode, stdout, transports } = await cli(['run', 'base:packages']);
			const logs = readdirSync(path.join(directory, '.taskop/logs'));

			expect(exitCode).toBe(0);
			expect(stdout).toContain('Plan:\n  [web1] base:packages\n  [web2] base:packages');
			expect(stdout).toContain('[web1] ✓ base:packages  changed');
			expect(stdout).toContain('Summary:');
			expect(logs).toEqual([expect.stringMatching(/-base_packages\.ndjson$/)]);
			expect(stdout).toContain(`Log: ${path.join('.taskop/logs', logs[0])}`);
			expect(transports.web1.scripts().some((script) => script.includes('apt-get install -y ufw'))).toBe(true);
		});

		it('prints how the config was loaded and writes it to the log', async () => {
			const { stderr } = await cli(['run', 'base:packages']);
			const [log] = readdirSync(path.join(directory, '.taskop/logs'));
			const [created, loaded, started] = readFileSync(path.join(directory, '.taskop/logs', log), 'utf8')
				.split('\n')
				.slice(0, 3)
				.map((line) => JSON.parse(line) as Record<string, unknown>);

			expect(stderr).toBe('Config taskop.config.ts loaded in 120 ms (node)\n');
			expect(created.type).toBe('run.created');
			expect(loaded).toMatchObject({
				type: 'config.loaded',
				path: path.join(directory, 'taskop.config.ts'),
				loader: 'node',
				durationMs: 120,
			});
			expect(started.type).toBe('run.started');
		});

		it('a failed task: exit code 1', async () => {
			expect((await cli(['run', 'broken'])).exitCode).toBe(1);
		});

		it('selection flags reach the plan: --hosts, --tags', async () => {
			const { stdout } = await cli(['run', 'base', '--hosts', 'web2', '--tags', 'apt']);

			expect(stdout).toContain('Plan:\n  [web2] base:packages\n\n');
		});

		it('plan errors are printed and nothing runs: exit code 2', async () => {
			const { exitCode, stderr, transports } = await cli(['run', 'maintenance', 'nothing']);

			expect(exitCode).toBe(2);
			expect(stderr).toContain('The plan can\'t be run:');
			expect(stderr).toContain('selector `nothing` matched no task');
			expect(stderr).toContain('`maintenance:reboot` are bound to no hosts');
			expect(transports.web1.calls).toEqual([]);
		});

		it('a rejected run is in the log, but stdout stays empty: the errors are all it has to say', async () => {
			const { stdout } = await cli(['run', 'nothing']);
			const [log] = readdirSync(path.join(directory, '.taskop/logs'));

			expect(stdout).toBe('');
			expect(log).toMatch(/-nothing\.ndjson$/);
			expect(readFileSync(path.join(directory, '.taskop/logs', log), 'utf8')).toContain('"type":"run.rejected"');
		});

		it('exec with unknown hosts prints the plan errors to stderr: exit code 2', async () => {
			const { exitCode, stderr } = await cli(['exec', 'uptime', '--hosts', 'web9']);

			expect(exitCode).toBe(2);
			expect(stderr).toContain('The plan can\'t be run:');
			expect(stderr).toContain('`web9`');
		});

		it('a config that fails to load: exit code 2', async () => {
			const { exitCode, stderr } = await cli(
				['run', 'base'],
				{
					createTaskop: async () => Promise.reject(new ConfigLoadError('core.config.not-found', { path: 'taskop.config.ts' })),
				},
			);

			expect(exitCode).toBe(2);
			expect(stderr).toBe('taskop.config.ts not found\n');
		});

		it('no config in the directory and above: the error of the CLI itself, exit code 2', async () => {
			rmSync(path.join(directory, 'taskop.config.ts'));

			const { exitCode, stderr } = await cli(['run', 'base']);

			expect(exitCode).toBe(2);
			expect(stderr).toBe(
				`taskop.config.ts not found in ${directory} and above up to the root of the repository — give its path in \`--config\`\n`,
			);
		});

		it('without a TTY a dangerous task needs --yes', async () => {
			const refused = await cli(['run', 'base:sshd']);
			const confirmed = await cli(['run', 'base:sshd', '--yes']);

			expect(refused.exitCode).toBe(1);
			expect(refused.stdout).toContain('InteractionRequiredError');
			expect(confirmed.exitCode).toBe(0);
		});

		it('--check is passed to the run', async () => {
			const { exitCode, stdout } = await cli(['run', 'base:packages', '--check']);

			expect(exitCode).toBe(0);
			expect(stdout).toContain('Plan (--check):');
			expect(stdout).toContain('would-change');
		});

		it('Ctrl+C aborts the run: exit code 130', async () => {
			const controller = new AbortController();
			const transports: Record<string, FakeTransport> = {
				web1: createFakeTransport().on(
					'apt-get',
					() => {
						controller.abort();

						return { exitCode: null, stopReason: 'aborted' };
					},
				),
				web2: createFakeTransport(),
			};
			const { exitCode, stdout } = await cli(
				['run', 'base:packages'],
				{
					signal: controller.signal,
					runtime: createFakeRuntime({ remote: ({ hostName }) => transports[hostName] }),
				},
			);

			expect(exitCode).toBe(130);
			expect(stdout).toContain('Run aborted');
		});
	});

	describe('hosts: chooseFrom(…)', () => {
		it('without a terminal: a plan error with the hosts to choose from', async () => {
			const { exitCode, stderr, transports } = await cli(['run', 'docker']);

			expect(exitCode).toBe(2);
			expect(stderr).toContain('hosts of `docker:status` are chosen explicitly — use `--hosts` (`web1`, `web2`)');
			expect(transports.web1.calls).toEqual([]);
		});

		it('in a terminal: asks, prints the command to repeat without the question, runs on the chosen hosts', async () => {
			const asked: unknown[] = [];
			const { exitCode, stdout, transports } = await cli(
				['run', 'docker:status'],
				{
					interactive: true,
					chooseHosts: async (choice) => {
						asked.push(choice);

						return Promise.resolve(['web2']);
					},
				},
			);

			expect(exitCode).toBe(0);
			expect(asked).toEqual([{ taskIds: ['docker:status'], hostNames: ['web1', 'web2'] }]);
			expect(stdout).toContain('Without the question: taskop run docker:status --hosts web2\n');
			expect(stdout).toContain('Plan:\n  [web2] docker:status\n');
			expect(transports.web1.calls).toEqual([]);
			expect(transports.web2.scripts()).toContain('docker ps');
		});

		it('quotes the repeated command for the shell', async () => {
			const { stdout } = await cli(
				['run', 'docker:*'],
				{
					interactive: true,
					chooseHosts: async () => Promise.resolve(['web1', 'web2']),
				},
			);

			expect(stdout).toContain(`Without the question: taskop run 'docker:*' --hosts web1,web2\n`);
		});

		it('a cancelled question: exit code 130, nothing runs', async () => {
			const { exitCode, transports } = await cli(
				['run', 'docker'],
				{
					interactive: true,
					chooseHosts: async () => Promise.resolve(undefined),
				},
			);

			expect(exitCode).toBe(130);
			expect(transports.web1.calls).toEqual([]);
		});

		it('--hosts: no question', async () => {
			const { exitCode, transports } = await cli(
				['run', 'docker', '--hosts', 'web1'],
				{
					interactive: true,
					chooseHosts: async () => Promise.reject(new Error('must not ask')),
				},
			);

			expect(exitCode).toBe(0);
			expect(transports.web1.scripts()).toContain('docker ps');
		});
	});

	describe('exec', () => {
		it('runs the command as written on the selected hosts', async () => {
			const { exitCode, stdout, transports } = await cli(['exec', 'docker compose ps | grep -c Up', '--hosts', 'public']);

			expect(exitCode).toBe(0);
			expect(stdout).toContain('Plan:\n  [web1] exec:command');
			expect(transports.web1.scripts().some((script) => script.includes('docker compose ps | grep -c Up'))).toBe(true);
			expect(transports.web2.calls).toEqual([]);
			expect(readdirSync(path.join(directory, '.taskop/logs'))).toEqual([expect.stringMatching(/-exec\.ndjson$/)]);
		});

		it('a failed command: exit code 1', async () => {
			expect((await cli(['exec', 'exit-badly', '--hosts', 'web2'])).exitCode).toBe(1);
		});
	});

	describe('vars', () => {
		it('prints the vars of every host of --hosts, of every host without it; an unknown host is an argument error', async () => {
			const { exitCode, stdout } = await cli(['vars', '--hosts', 'web1,web2', '--var', 'region=eu']);

			expect(exitCode).toBe(0);
			expect(stdout).toBe('vars web1:\n  region  eu  --var\n\nvars web2:\n  region  eu  --var\n');
			expect(await cli(['vars', '--var', 'region=eu'])).toMatchObject({ exitCode: 0, stdout });
			expect(await cli(['vars', '--hosts', 'web9']))
				.toMatchObject({ exitCode: 2, stdout: '', stderr: expect.stringContaining('`web9` is not registered') });
		});

		it('selectors pick the hosts as taskop run does', async () => {
			const { exitCode, stdout } = await cli(['vars', 'broken']);

			expect(exitCode).toBe(0);
			expect(stdout).toBe('vars web2:\n  none\n');
		});
	});

	describe('facts', () => {
		const DockerDaemon = { ServerVersion: '28.3.0', LoggingDriver: 'journald', Driver: 'overlay2', DockerRootDir: '/var/lib/docker' };
		const Eth0 = '2: eth0    inet 192.168.1.10/24 brd 192.168.1.255 scope global eth0\\       valid_lft forever\n';

		it('a query: a block of facts per host, without a plan, a report or a log', async () => {
			const transports = {
				web1: answerFacts(createFakeTransport(), {
					dockerInfo: { stdout: `${JSON.stringify(DockerDaemon)}\n` },
					dockerComposeVersion: { exitCode: 1 },
					ipAddresses: { stdout: Eth0 },
				}),
				web2: createFakeTransport(),
			};
			const { exitCode, stdout } = await cli(
				['facts', '--hosts', 'web1'],
				{
					runtime: createFakeRuntime({ remote: ({ hostName }) => (hostName === 'web1' ? transports.web1 : transports.web2) }),
				},
			);

			expect(exitCode).toBe(0);
			// the groups themselves — in views/facts/format-facts.test.ts
			expect(stdout.split('\n')).toEqual(expect.arrayContaining([
				'facts web1:',
				'  system',
				'    OS              debian 12 (bookworm)',
				'    eth0       192.168.1.10',
				'    version         28.3.0, compose not installed',
			]));
			expect(transports.web2.calls).toEqual([]);
			expect(existsSync(path.join(directory, '.taskop/logs'))).toBe(false);
		});

		it('a failed host is shown with its error: exit code 1', async () => {
			const { exitCode, stdout } = await cli(
				['facts', '--hosts', 'web2'],
				{
					runtime: createFakeRuntime({
						remote: () => createFakeTransport().on('true', { exitCode: 255, stderr: 'Connection refused' }),
					}),
				},
			);

			expect(exitCode).toBe(1);
			expect(stdout).toBe('facts web2:\n  ✗ Failed to connect to web2: Connection refused\n');
		});

		it('without --hosts: every host of the config', async () => {
			const { stdout } = await cli(
				['facts'],
				{
					runtime: createFakeRuntime({
						remote: () => createFakeTransport().on('true', { exitCode: 255, stderr: 'Connection refused' }),
					}),
				},
			);

			// the blocks come in the order the hosts finish
			expect(stdout.split('\n').filter((line) => line.startsWith('facts ')).toSorted()).toEqual(['facts web1:', 'facts web2:']);
		});
	});
});

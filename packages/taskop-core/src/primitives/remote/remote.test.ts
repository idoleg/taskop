import { raw, rawShell, UnsafeInterpolationError } from 'taskop-shell';
import { describe, expect, it } from 'vitest';

import { CommandFailedError, PreflightMutationError, SecretArgumentError, unsafeSecretArg } from '../../execution/index.ts';
import { createTestContext } from '../../runner/testing/context.fake.ts';
import { createFakeTransport } from '../../services/transport/transport.fake.ts';

import type { RunEvent } from '../../run-model/index.ts';
import { local } from '../local/index.ts';
import { maskSecret } from '../secrets/index.ts';

import { remote } from './remote.ts';

const eventTypes = (events: readonly RunEvent[]): string[] => events.map((event) => event.type);

const findEvent = <Type extends RunEvent['type']>(
	events: readonly RunEvent[],
	type: Type,
): Extract<RunEvent, { type: Type }> | undefined => events.find((event): event is Extract<RunEvent, { type: Type }> => event.type === type);

describe('remote', () => {
	it('quotes values and runs the command through the host transport', async () => {
		const transport = createFakeTransport();
		const { ctx } = createTestContext({ transport });

		await remote(ctx)`docker compose -f ${'/root/app/compose.yml'} up -d ${['app api', 'vector']}`;

		expect(transport.texts()).toEqual([`docker compose -f /root/app/compose.yml up -d 'app api' vector`]);
	});

	it('takes an array of words, as local does, with the same options', async () => {
		const transport = createFakeTransport().on('git', { stdout: 'abc' });
		const localTransport = createFakeTransport();
		const { ctx } = createTestContext({ transport, localTransport });
		const words = ['git', '-C', '/srv/my app', 'log', '$(id)', '|', 'wc'];

		expect(await remote(ctx, { readOnly: true })(words)).toMatchObject({ status: 'ok', stdout: 'abc' });
		await local(ctx)(['docker', 'run', '--name', 'my app', ['-p', 80]]);
		expect(transport.texts()).toEqual([`git -C '/srv/my app' log '$(id)' '|' wc`]);
		expect(localTransport.texts()).toEqual([`docker run --name 'my app' -p 80`]);
	});

	it('is a step: changed by default, ok for readOnly', async () => {
		const { ctx } = createTestContext();

		expect(await remote(ctx)`ufw allow 22/tcp`).toMatchObject({ status: 'changed', changed: true, executed: true, exitCode: 0 });
		expect(await remote(ctx, { readOnly: true })`cat /etc/hostname`).toMatchObject({ status: 'ok', changed: false });
	});

	it('emits step and command events with host, task and ids', async () => {
		const transport = createFakeTransport().on('uptime', { stdout: 'line 1\nline 2\n', stderr: 'warning' });
		const { ctx, events } = createTestContext({ transport, hostName: 'web1', name: 'base:status' });

		await remote(ctx, { readOnly: true, quiet: true })`uptime`;

		expect(eventTypes(events)).toEqual([
			'step.started',
			'command.started',
			'command.output',
			'command.output',
			'command.output',
			'command.finished',
			'step.finished',
		]);
		expect(findEvent(events, 'command.started')).toMatchObject({
			commandId: 1,
			hostName: 'web1',
			taskId: 'base:status',
			stepId: 1,
			command: 'uptime',
			readOnly: true,
			transmittedViaStdin: false,
		});
		expect(events.filter((event) => event.type === 'command.output')).toMatchObject([
			{ stream: 'stdout', line: 'line 1', quiet: true },
			{ stream: 'stdout', line: 'line 2', quiet: true },
			{ stream: 'stderr', line: 'warning', quiet: true },
		]);
		expect(findEvent(events, 'step.finished')).toMatchObject({ stepId: 1, name: 'uptime', status: 'ok', durationMs: 0 });
	});

	it('numbers steps per task and commands per run', async () => {
		const fakeRun = createTestContext();
		const next = fakeRun.createContext('task', 'base:next');

		await remote(fakeRun.ctx)`one`;
		await remote(next)`two`;

		const started = fakeRun.events.filter((event) => event.type === 'command.started');

		expect(started.map((event) => [event.taskId, event.stepId, event.commandId])).toEqual([
			['test:task', 1, 1],
			['base:next', 1, 2],
		]);
	});

	it('`name` names the step; the command keeps its own text', async () => {
		const fakeRun = createTestContext({ transport: createFakeTransport() });

		await remote(fakeRun.ctx, { readOnly: true, name: 'facts' })`cat /etc/os-release`;

		expect(fakeRun.events.find((event) => event.type === 'step.started')).toMatchObject({ name: 'facts' });
		expect(fakeRun.events.find((event) => event.type === 'command.started')).toMatchObject({ command: 'cat /etc/os-release' });
	});

	it('marks commands with raw() fragments', async () => {
		const { ctx, events } = createTestContext();

		await remote(ctx)`echo ${raw('$HOME')}`;

		expect(findEvent(events, 'command.started')).toMatchObject({ command: 'echo $HOME', unescaped: true });
	});

	it('passes input through stdin and the timeout to the transport', async () => {
		const transport = createFakeTransport();
		const { ctx } = createTestContext({ transport });

		await remote(ctx, { input: 'payload', timeout: '5m' })`cat > /tmp/file`;

		expect(transport.calls).toEqual([{ kind: 'exec', text: 'cat > /tmp/file', script: 'cat > /tmp/file', input: 'payload' }]);
	});

	it('rejects an invalid timeout before running anything', async () => {
		const transport = createFakeTransport();
		const { ctx } = createTestContext({ transport });

		await expect(remote(ctx, { timeout: '5 minutes' })`sleep 1`).rejects.toMatchObject({ code: 'core.duration.invalid' });
		expect(transport.calls).toEqual([]);
	});

	describe('failures', () => {
		it('the details keep only the end of a long stderr, where the reason is; `stderr` keeps all of it', async () => {
			const progress = Array.from({ length: 500 }, (_, index) => ` layer-${index} Downloading`);
			const stderr = [...progress, 'timeout waiting for dependencies'].join('\n');
			const transport = createFakeTransport().on('up', { exitCode: 1, stderr });
			const { ctx } = createTestContext({ transport, hostName: 'web1' });

			const error: unknown = await remote(ctx)`docker compose up`.catch((caught: unknown) => caught);

			if (!(error instanceof CommandFailedError)) {
				throw new Error('expected CommandFailedError');
			}

			expect(error.details).toEqual({
				command: 'docker compose up',
				exitCode: 1,
				host: 'web1',
				stderrTail: [...progress.slice(-19), 'timeout waiting for dependencies'].join('\n'),
				stderrCut: true,
			});
			expect(error.stderr).toBe(stderr);
		});

		it('throws CommandFailedError with a masked command and output', async () => {
			const transport = createFakeTransport()
				.on('deploy', { exitCode: 3, stdout: 'token super-secret', stderr: 'boom super-secret' });
			const { ctx, events } = createTestContext({ transport, hostName: 'web1' });
			const token = maskSecret(ctx, 'super-secret');

			const error: unknown = await remote(ctx)`deploy --token ${unsafeSecretArg(token)}`.catch((caught: unknown) => caught);

			expect(error).toBeInstanceOf(CommandFailedError);
			expect(error).toMatchObject({
				command: 'deploy --token ***',
				exitCode: 3,
				stdout: 'token ***',
				stderr: 'boom ***',
				host: 'web1',
			});
			expect(JSON.stringify((error as CommandFailedError).details)).not.toContain('super-secret');
			expect(findEvent(events, 'step.finished')).toMatchObject({ status: 'failed' });
		});

		it('returns the result with nothrow', async () => {
			const transport = createFakeTransport().on('cat', { exitCode: 1, stderr: 'No such file' });
			const { ctx } = createTestContext({ transport });

			expect(await remote(ctx, { readOnly: true, nothrow: true })`cat /missing`).toMatchObject({
				status: 'ok',
				exitCode: 1,
				stderr: 'No such file',
			});
		});

		it('reports a stopped command with the reason', async () => {
			const transport = createFakeTransport().on('sleep', { exitCode: null, stopReason: 'timeout' });
			const { ctx, events } = createTestContext({ transport });

			await expect(remote(ctx, { timeout: '1s' })`sleep 10`).rejects
				.toMatchObject({ code: 'core.command.failed', details: { exitCode: null, stopReason: 'timeout' } });
			expect(findEvent(events, 'command.finished')).toMatchObject({ exitCode: null, reason: 'timeout' });
		});

		it('ignoreErrors keeps the task going with a failed ignored step', async () => {
			const transport = createFakeTransport().on('apt-get', { exitCode: 100, stderr: 'locked' });
			const { ctx, events } = createTestContext({ transport });

			expect(await remote(ctx, { ignoreErrors: true })`apt-get install -y ufw`).toMatchObject({
				status: 'failed',
				ignored: true,
				changed: false,
				exitCode: 100,
				stderr: 'locked',
			});
			expect(findEvent(events, 'step.finished')).toMatchObject({ status: 'failed', ignored: true });
			expect(findEvent(events, 'log')).toMatchObject({ level: 'warn' });
		});
	});

	describe('creates / removes / unless', () => {
		it('creates: skips the command when the path exists', async () => {
			const transport = createFakeTransport().on('test -e /usr/bin/docker', { exitCode: 0 });
			const { ctx } = createTestContext({ transport });

			const result = await remote(ctx, { creates: '/usr/bin/docker' })`curl -fsSL https://get.docker.com | sh`;

			expect(result).toMatchObject({ status: 'ok', executed: false });
			expect(transport.texts()).toEqual(['test -e /usr/bin/docker']);
		});

		it('creates: runs the command when the path is missing', async () => {
			const transport = createFakeTransport().on('test -e', { exitCode: 1 });
			const { ctx } = createTestContext({ transport });

			const result = await remote(ctx, { creates: '/usr/bin/docker' })`install-docker`;

			expect(result).toMatchObject({ status: 'changed', executed: true });
			expect(transport.texts()).toEqual(['test -e /usr/bin/docker', 'install-docker']);
		});

		it('removes: runs the command only when the path exists', async () => {
			const transport = createFakeTransport().on('test -e', { exitCode: 1 });
			const { ctx } = createTestContext({ transport });

			expect(await remote(ctx, { removes: '/opt/legacy' })`rm -rf /opt/legacy`).toMatchObject({ status: 'ok', executed: false });
		});

		it('unless: the condition is a ready command, values in it are quoted', async () => {
			const transport = createFakeTransport().on('ufw status', { exitCode: 0 });
			const { ctx, events } = createTestContext({ transport });

			const result = await remote(ctx, { unless: rawShell`ufw status | grep -q ${'Status: active'}` })`ufw --force enable`;

			expect(result).toMatchObject({ status: 'ok', executed: false });
			expect(transport.texts()).toEqual([`ufw status | grep -q 'Status: active'`]);
			expect(findEvent(events, 'command.started')).toMatchObject({ readOnly: true, stepId: 1, condition: true });
		});

		it('unless: a plain string is not accepted — it would be code', () => {
			const { ctx } = createTestContext({ transport: createFakeTransport() });

			// @ts-expect-error only `rawShell`: a JS template with a value in a string condition is an injection
			expect(() => remote(ctx, { unless: 'ufw status' })).toBeDefined();
		});

		it('a stopped condition is an error, not a false condition', async () => {
			const transport = createFakeTransport().on('test -e', { exitCode: null, stopReason: 'aborted' });
			const { ctx } = createTestContext({ transport });

			await expect(remote(ctx, { creates: '/x' })`install`).rejects.toThrow(CommandFailedError);
			expect(transport.texts()).toEqual(['test -e /x']);
		});
	});

	describe('values in the template', () => {
		it('a value inside single quotes of the template fails before anything runs', async () => {
			const transport = createFakeTransport();
			const { ctx } = createTestContext({ transport });
			const name = '$(rm -rf /)';

			await expect(remote(ctx)`echo 'hello ${name}'`).rejects.toThrow(UnsafeInterpolationError);
			expect(transport.texts()).toEqual([]);
		});
	});

	describe('--check', () => {
		it('does not run changing commands and reports would-change', async () => {
			const transport = createFakeTransport();
			const { ctx, events } = createTestContext({ transport, mode: { check: true } });

			const result = await remote(ctx)`systemctl restart ssh`;

			expect(result).toMatchObject({ status: 'would-change', executed: false });
			expect(transport.calls).toEqual([]);
			expect(findEvent(events, 'step.finished')).toMatchObject({ name: 'systemctl restart ssh', status: 'would-change' });
		});

		it('names the step of a named changing command with its text: no command line shows it', async () => {
			const { ctx, events } = createTestContext({ mode: { check: true } });

			await remote(ctx, { name: 'systemctl' })`systemctl restart ssh`;
			await remote(ctx, { name: 'os', readOnly: true })`cat /etc/os-release`;

			expect(events.filter((event) => event.type === 'step.started').map((event) => event.name))
				.toEqual(['systemctl: systemctl restart ssh', 'os']);
		});

		it('runs read-only commands and conditions', async () => {
			const transport = createFakeTransport().on('test -e', { exitCode: 1 });
			const { ctx } = createTestContext({ transport, mode: { check: true } });

			expect(await remote(ctx, { readOnly: true })`cat /etc/os-release`).toMatchObject({ status: 'ok', executed: true });
			expect(await remote(ctx, { creates: '/usr/bin/docker' })`install-docker`).toMatchObject({ status: 'would-change' });
			expect(transport.texts()).toEqual(['cat /etc/os-release', 'test -e /usr/bin/docker']);
		});
	});

	describe('preflight', () => {
		it('allows read-only commands', async () => {
			const { ctx } = createTestContext({ kind: 'preflight' });

			expect(await remote(ctx, { readOnly: true })`df -k`).toMatchObject({ status: 'ok' });
		});

		it('rejects a command without readOnly with PreflightMutationError', async () => {
			const transport = createFakeTransport();
			const { ctx } = createTestContext({ kind: 'preflight', transport });

			await expect(remote(ctx)`rm -rf /tmp/x`).rejects.toThrow(PreflightMutationError);
			expect(transport.calls).toEqual([]);
		});
	});

	describe('secrets in arguments', () => {
		it('rejects a secret value with a hint to use input', async () => {
			const transport = createFakeTransport();
			const { ctx } = createTestContext({ transport });
			const password = maskSecret(ctx, 'registry-password');

			// the type rejects a secret already (secret-arguments.test.ts): the casts check what is left to the runtime
			await expect(remote(ctx)`docker login -p ${password as string}`).rejects.toThrow(SecretArgumentError);
			await expect(remote(ctx)`docker login -p ${[password as string]}`).rejects
				.toMatchObject({ code: 'core.command.secret-argument', details: { kind: 'local' } });
			expect(transport.calls).toEqual([]);
		});

		it('rejects a secret inside a longer value', async () => {
			const transport = createFakeTransport();
			const { ctx } = createTestContext({ transport });
			const token = maskSecret(ctx, 'super-secret-token');

			await expect(remote(ctx)`curl -H ${`Authorization: Bearer ${token}`}`).rejects.toThrow(SecretArgumentError);
			expect(transport.calls).toEqual([]);
		});

		it('rejects a secret key', async () => {
			const { ctx } = createTestContext();
			const key = { label: 'env:TOKEN', read: async (): Promise<string> => 'value' };

			// @ts-expect-error a key is not a command value
			await expect(remote(ctx)`tool ${key}`).rejects.toThrow(SecretArgumentError);
		});

		it('allows an explicit unsafeSecretArg and masks it in events', async () => {
			const transport = createFakeTransport();
			const { ctx, events } = createTestContext({ transport });
			const token = maskSecret(ctx, 'token with spaces');

			await remote(ctx)`tool --token ${unsafeSecretArg(token)}`;

			expect(transport.texts()).toEqual([`tool --token 'token with spaces'`]);
			expect(findEvent(events, 'command.started')).toMatchObject({ command: `tool --token '***'` });
		});

		it('passes secrets through input', async () => {
			const transport = createFakeTransport();
			const { ctx } = createTestContext({ transport });
			const password = maskSecret(ctx, 'registry-password');

			await remote(ctx, { input: password })`docker login --password-stdin`;

			expect(transport.calls).toEqual([{
				kind: 'exec',
				text: 'docker login --password-stdin',
				script: 'docker login --password-stdin',
				input: 'registry-password',
			}]);
		});

		it('secretStdout: stdout is returned but never reaches events', async () => {
			const transport = createFakeTransport().on('op read', { stdout: 'value-from-vault\n', stderr: 'op: warning\n' });
			const { ctx, events } = createTestContext({ transport });

			const { stdout } = await remote(ctx, { readOnly: true, secretStdout: true })`op read ${'op://vault/item/field'}`;

			expect(stdout).toBe('value-from-vault\n');
			expect(JSON.stringify(events)).not.toContain('value-from-vault');
			expect(events.filter((event) => event.type === 'command.output')).toMatchObject([{ stream: 'stderr', line: 'op: warning' }]);
		});

		it('secretStdout: a failure doesn\'t carry stdout either', async () => {
			const transport = createFakeTransport().on('op read', { exitCode: 1, stdout: 'partial-value\n', stderr: 'not found\n' });
			const { ctx } = createTestContext({ transport });

			const error = await remote(ctx, { readOnly: true, secretStdout: true })`op read ${'op://vault/item/field'}`
				.catch((caught: unknown) => caught);

			expect(error).toBeInstanceOf(CommandFailedError);
			expect(error).toMatchObject({ stdout: '', stderr: 'not found\n' });
		});
	});
});

describe('local', () => {
	it('runs through the local transport', async () => {
		const transport = createFakeTransport();
		const localTransport = createFakeTransport();
		const { ctx } = createTestContext({ transport, localTransport });

		await local(ctx)`op whoami`;

		expect(localTransport.texts()).toEqual(['op whoami']);
		expect(transport.calls).toEqual([]);
	});

	it('a failure inside a task of a host says it was local, not on the host', async () => {
		const localTransport = createFakeTransport().on('docker run', { exitCode: 1, stderr: 'no docker daemon\n' });
		const { ctx } = createTestContext({ localTransport, hostName: 'edge' });

		const error = await local(ctx)`docker run --rm postgres:18-alpine psql`.catch((caught: unknown) => caught);

		expect(error).toBeInstanceOf(CommandFailedError);
		expect(error).toMatchObject({ host: undefined, details: { host: undefined, exitCode: 1 } });
	});

	it('in RunContext: no host, no step, only command events', async () => {
		const localTransport = createFakeTransport().on('op read', { stdout: 'value' });
		const fakeRun = createTestContext({ localTransport });
		const runCtx = fakeRun.createContext('run');

		const result = await local(runCtx, { readOnly: true })`op read ${'op://vault/item/field'}`;

		expect(result).toMatchObject({ status: 'ok', stdout: 'value' });
		expect(eventTypes(fakeRun.events)).toEqual(['command.started', 'command.output', 'command.finished']);
		expect(findEvent(fakeRun.events, 'command.started')?.hostName).toBeUndefined();
	});

	it.each(['run', 'preflight'] as const)('in %s context requires readOnly', async (kind) => {
		const localTransport = createFakeTransport();
		const fakeRun = createTestContext({ localTransport });
		const command = local(fakeRun.createContext(kind))`touch /tmp/x`;

		await expect(command).rejects.toThrow(PreflightMutationError);
		await expect(command).rejects.toMatchObject({ code: 'core.command.read-only', details: { phase: kind, command: 'touch /tmp/x' } });
		expect(localTransport.calls).toEqual([]);
	});
});

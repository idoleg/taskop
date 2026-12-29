import { mkdtemp, rm, stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { rawShell } from 'taskop-shell';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { ProcessOptions, ProcessRunner } from '../process/index.ts';
import { SyncError } from '../transfer/index.ts';
import { createTransportCommand, toBashCommand, toStrictScript } from '../transport-command.ts';
import type { CommandResult } from '../transport.types.ts';

import type { SshConnection } from './ssh-args.ts';
import { createSshTransport, withoutLocale } from './ssh-transport.ts';

interface RecordedProcess {
	readonly command: string;
	readonly args: readonly string[];
	readonly options?: ProcessOptions;
}

interface RecordingRunner {
	readonly calls: RecordedProcess[];
	readonly runProcess: ProcessRunner;
}

const succeed = (): CommandResult => ({ exitCode: 0, stdout: '', stderr: '' });

const createRecordingRunner = (respond: (call: RecordedProcess) => CommandResult = succeed): RecordingRunner => {
	const calls: RecordedProcess[] = [];
	const runProcess: ProcessRunner = async (command, args, options) => {
		const call = { command, args, options };

		calls.push(call);

		return respond(call);
	};

	return { calls, runProcess };
};

const web1: SshConnection = { host: '203.0.113.10', port: 2222, user: 'root' };

describe('withoutLocale', () => {
	it('drops LANG and LC_* for ssh, keeps the rest', () => {
		expect(withoutLocale({ LANG: 'C.UTF-8', LC_CTYPE: 'UTF-8', LC_ALL: 'C', SSH_AUTH_SOCK: '/tmp/agent', PATH: '/usr/bin' }))
			.toEqual({ SSH_AUTH_SOCK: '/tmp/agent', PATH: '/usr/bin' });
	});
});

describe('createSshTransport', () => {
	let controlDirectory: string;

	beforeEach(async () => {
		controlDirectory = path.join(await mkdtemp(path.join(os.tmpdir(), 'taskop-ssh-')), 'cm');
	});

	afterEach(async () => {
		await rm(path.dirname(controlDirectory), { recursive: true, force: true });
	});

	it('runs the command through ssh wrapped into bash -c and passes the options through', async () => {
		const { calls, runProcess } = createRecordingRunner();
		const transport = createSshTransport({ connection: web1, controlDirectory, runProcess });
		const signal = new AbortController().signal;

		await transport.exec(createTransportCommand(rawShell`cat ${'/etc/os-release'}`), { signal, timeoutMs: 1000 });

		expect(calls).toHaveLength(1);
		expect(calls[0].command).toBe('ssh');

		const script = `__tq1=/etc/os-release\ncat \${__tq1+"$__tq1"}`;

		expect(calls[0].args.slice(-3)).toEqual(['root@203.0.113.10', '--', toBashCommand(script)]);
		expect(calls[0].args).toContain(`ControlPath=${path.join(controlDirectory, '%C')}`);
		expect(calls[0].options).toMatchObject({ signal, timeoutMs: 1000 });
		expect(Object.keys(calls[0].options?.env ?? {}).some((key) => key === 'LANG' || key.startsWith('LC_'))).toBe(false);
	});

	it('downloads binary stdout through ssh bash -c without changing the file path or become handling', async () => {
		const { calls, runProcess } = createRecordingRunner();
		const transport = createSshTransport({ connection: { ...web1, become: true }, controlDirectory, runProcess });
		const signal = new AbortController().signal;
		const localPath = path.join(os.tmpdir(), 'archive.tar.gz.part');

		await transport.download(createTransportCommand(rawShell`tar -czf - ${'/var/lib/my app'}`), localPath, { signal });

		expect(calls).toHaveLength(1);
		expect(calls[0].command).toBe('ssh');
		expect(calls[0].args.slice(-3)).toEqual([
			'root@203.0.113.10',
			'--',
			toBashCommand(`__tq1='/var/lib/my app'\ntar -czf - \${__tq1+"$__tq1"}`, true),
		]);
		expect(calls[0].options).toMatchObject({ signal, stdoutFile: localPath });
		expect(calls[0].options?.onStdoutChunk).toBeTypeOf('function');
	});

	it('creates the control socket directory with private permissions', async () => {
		const { runProcess } = createRecordingRunner();

		await createSshTransport({ connection: web1, controlDirectory, runProcess }).exec(createTransportCommand(rawShell`uptime`));

		expect((await stat(controlDirectory)).mode & 0o777).toBe(0o700);
	});

	it('syncs with rsync over ssh with the same options', async () => {
		const { calls, runProcess } = createRecordingRunner(() => ({ exitCode: 0, stdout: '<f+++++++++ dump.sql\n', stderr: '' }));
		const transport = createSshTransport({ connection: web1, controlDirectory, runProcess });

		const result = await transport.sync('./dumps', '/root/app/dumps', { delete: true });

		expect(result.changes).toEqual(['<f+++++++++ dump.sql']);
		expect(calls[0].command).toBe('rsync');
		expect(calls[0].args).toContain('--delete');
		expect(calls[0].args.at(-1)).toBe('root@203.0.113.10:/root/app/dumps/');
		expect(calls[0].args[calls[0].args.indexOf('-e') + 1]).toContain('BatchMode=yes');
	});

	it('fails sync with SyncError', async () => {
		const { runProcess } = createRecordingRunner(() => ({ exitCode: 23, stdout: '', stderr: 'rsync: permission denied' }));
		const transport = createSshTransport({ connection: web1, controlDirectory, runProcess });

		await expect(transport.sync('./dumps', '/root/app/dumps')).rejects.toBeInstanceOf(SyncError);
		await expect(transport.sync('./dumps', '/root/app/dumps')).rejects
			.toMatchObject({ code: 'core.sync.failed', details: { stderr: 'rsync: permission denied', exitCode: 23 } });
	});

	it('a script with a secret goes to bash -s through stdin, not into argv', async () => {
		const { calls, runProcess } = createRecordingRunner();
		const transport = createSshTransport({ connection: { ...web1, become: true }, controlDirectory, runProcess });

		await transport.exec(createTransportCommand(rawShell`TOKEN=${'secret-value'}`, { viaStdin: true }));

		expect(calls[0].args.at(-1)).toBe('sudo -n bash -s');
		expect(calls[0].args.join(' ')).not.toContain('secret-value');
		expect(calls[0].options?.input).toBe(toStrictScript(`__tq1=secret-value\nTOKEN=\${__tq1+"$__tq1"}`));
	});

	it('with become runs commands through sudo -n', async () => {
		const { calls, runProcess } = createRecordingRunner();
		const transport = createSshTransport({ connection: { ...web1, become: true }, controlDirectory, runProcess });

		await transport.exec(createTransportCommand(rawShell`id -u`));

		expect(calls.map((call) => call.args.at(-1))).toEqual([toBashCommand('id -u', true)]);
	});

	it('keeps the commands through the master within the limit of channels; one of its own connection is not counted', async () => {
		let running = 0;
		let mostRunning = 0;
		let release = (): void => undefined;
		const gate = new Promise<void>((resolve) => {
			release = resolve;
		});
		const runProcess: ProcessRunner = async () => {
			running += 1;
			mostRunning = Math.max(mostRunning, running);
			await gate;
			running -= 1;

			return succeed();
		};
		const transport = createSshTransport({ connection: web1, controlDirectory, runProcess, maxParallelChannels: 2 });
		const command = createTransportCommand(rawShell`uptime`);
		const commands = [
			...Array.from({ length: 5 }, async () => transport.exec(command)),
			transport.exec(command, { multiplex: false }),
		];

		// every exec first creates the control directory on disk: under a loaded `pnpm check` that takes more than a fixed 10 ms
		await vi.waitFor(() => {
			expect(running).toBe(3);
		});

		release();
		await Promise.all(commands);

		expect(mostRunning).toBe(3);
	});

	it('runs a command without the shared connection when asked', async () => {
		const { calls, runProcess } = createRecordingRunner();
		const transport = createSshTransport({ connection: web1, controlDirectory, runProcess });

		await transport.exec(createTransportCommand(rawShell`uptime`), { multiplex: false });

		expect(calls[0].args).toContain('ControlPath=none');
	});

	it('disconnect closes only the own socket, close — the jump hosts too', async () => {
		const { calls, runProcess } = createRecordingRunner();
		const connection: SshConnection = { host: '10.0.0.2', user: 'root', jumpHost: web1 };
		const transport = createSshTransport({ connection, controlDirectory, runProcess });

		await transport.disconnect();

		expect(calls.map((call) => call.args.at(-1))).toEqual(['root@10.0.0.2']);

		await transport.close();

		expect(calls.slice(1).map((call) => call.args.at(-1)).sort()).toEqual(['root@10.0.0.2', 'root@203.0.113.10']);
	});

	it('keepConnections: the masters persist that long, close leaves them; disconnect still drops its own', async () => {
		const { calls, runProcess } = createRecordingRunner();
		const connection = { ...web1, name: 'web1' };
		const transport = createSshTransport({ connection, controlDirectory, keepConnections: '600s', runProcess });

		await transport.exec(createTransportCommand(rawShell`true`));
		await transport.close();

		expect(calls).toHaveLength(1);
		expect(calls[0].args).toContain('ControlPersist=600s');
		expect(calls[0].args).toContain(`ControlPath=${path.join(controlDirectory, 'web1-%C')}`);

		await transport.disconnect();

		expect(calls[1].args.slice(0, 2)).toEqual(['-O', 'exit']);
	});

	it('a kept connection is a running master of its socket, asked with ssh -O check for the host and each jump host', async () => {
		// only the master of web1 runs
		const { calls, runProcess } = createRecordingRunner((call) => (
			call.args.includes('root@203.0.113.10')
				? { exitCode: 0, stdout: '', stderr: 'Master running (pid=15011)\r\n' }
				: { exitCode: 255, stdout: '', stderr: 'Control socket connect: No such file or directory\r\n' }
		));
		const jumpHost = { ...web1, name: 'web1' };
		const direct = createSshTransport({ connection: jumpHost, controlDirectory, runProcess });
		const behindJump = createSshTransport({
			connection: { name: 'web2', host: '10.0.0.2', user: 'root', jumpHost },
			controlDirectory,
			runProcess,
		});

		await expect(direct.keptConnections()).resolves.toEqual({ host: true, jumpHosts: [] });
		expect(calls[0].args.slice(0, 4)).toEqual(['-O', 'check', '-o', `ControlPath=${path.join(controlDirectory, 'web1-%C')}`]);
		await expect(behindJump.keptConnections()).resolves.toEqual({ host: false, jumpHosts: [{ name: 'web1', kept: true }] });
		expect(calls.slice(1).map((call) => call.args.at(-1))).toEqual(['root@10.0.0.2', 'root@203.0.113.10']);
	});

	it('closes the control socket without a signal, so it works after an abort', async () => {
		const noMaster = (): CommandResult => ({ exitCode: 255, stdout: '', stderr: 'Control socket connect: No such file' });
		const { calls, runProcess } = createRecordingRunner(noMaster);
		const transport = createSshTransport({ connection: web1, controlDirectory, runProcess });

		await expect(transport.close()).resolves.toBeUndefined();
		expect(calls[0].command).toBe('ssh');
		expect(calls[0].options?.signal).toBeUndefined();
		expect(calls[0].args.slice(0, 2)).toEqual(['-O', 'exit']);
	});
});

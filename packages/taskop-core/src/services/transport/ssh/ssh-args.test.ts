import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { buildRsyncArguments } from '../transfer/index.ts';

import {
	assertRsyncRemotePath,
	assertSshEndpoint,
	buildSshControlArguments,
	buildSshExecArguments,
	buildSshOptions,
	buildSshRsyncTarget,
	collectJumpHosts,
	controlPathOf,
	fitsSocketPath,
	MaxSocketPathLength,
	resolveControlDirectory,
} from './ssh-args.ts';
import type { SshConnection, SshControl } from './ssh-args.ts';

const control: SshControl = { directory: '/repo/my-servers/.taskop/cm', persist: '60s' };
// the connections below have no `name`: the socket is the hash alone
const controlPath = '/repo/my-servers/.taskop/cm/%C';
const web1: SshConnection = { host: '203.0.113.10', port: 2222, user: 'root' };
const web2: SshConnection = { host: '10.0.0.2', port: 22, user: 'root', jumpHost: web1 };

const CommonOptions = [
	'-o', 'ControlMaster=auto',
	'-o', `ControlPath=${controlPath}`,
	'-o', 'ControlPersist=60s',
	'-o', 'BatchMode=yes',
	'-o', 'StrictHostKeyChecking=accept-new',
	'-o', 'ServerAliveInterval=15',
	'-o', 'ServerAliveCountMax=3',
	'-o', 'ConnectTimeout=10',
];

describe('buildSshExecArguments', () => {
	it('passes the remote command as a single argument after --', () => {
		expect(buildSshExecArguments(web1, control, `bash -c 'uptime'`)).toEqual([
			...CommonOptions,
			'-p', '2222',
			'root@203.0.113.10',
			'--',
			`bash -c 'uptime'`,
		]);
	});

	it('omits port and user when they are not set', () => {
		expect(buildSshExecArguments({ host: 'example.com' }, control, 'uptime')).toEqual([
			...CommonOptions,
			'example.com',
			'--',
			'uptime',
		]);
	});

	it.each([
		[2500, ['-o', 'ConnectTimeout=3']],
		[0, []],
	])('connectTimeoutMs %d of the host replaces the default', (connectTimeoutMs, expected) => {
		const options = buildSshExecArguments({ host: 'example.com', connectTimeoutMs }, control, 'uptime');

		expect(options).toEqual([...CommonOptions.slice(0, -2), ...expected, 'example.com', '--', 'uptime']);
	});

	it('the socket of a host of the config starts with its name; ControlPersist from the control', () => {
		const options = buildSshExecArguments({ ...web1, name: 'web1' }, { ...control, persist: '600s' }, 'uptime');

		expect(options).toContain('ControlPath=/repo/my-servers/.taskop/cm/web1-%C');
		expect(options).toContain('ControlPersist=600s');
		expect(controlPathOf({ host: 'example.com' }, '/cm')).toBe('/cm/%C');
	});
});

describe('jump host through ProxyCommand', () => {
	let fakeSshDirectory: string;

	beforeAll(async () => {
		fakeSshDirectory = await mkdtemp(path.join(os.tmpdir(), 'taskop-fake-ssh-'));
		// prints its argv separated by NUL, or writes it to $TASKOP_ARGS_FILE when stdout is taken by rsync
		await writeFile(
			path.join(fakeSshDirectory, 'ssh'),
			`#!/bin/sh\nif [ -n "$TASKOP_ARGS_FILE" ]; then printf '%s\\0' "$@" > "$TASKOP_ARGS_FILE"; exit 1; fi\nprintf '%s\\0' "$@"\n`,
			{ mode: 0o755 },
		);
	});

	afterAll(async () => {
		await rm(fakeSshDirectory, { recursive: true, force: true });
	});

	const fakeSshEnvironment = (): typeof process.env => ({ ...process.env, PATH: `${fakeSshDirectory}:${process.env.PATH}` });

	const findProxyCommand = (args: readonly string[]): string => {
		const option = args.find((arg) => arg.startsWith('ProxyCommand='));

		if (!option) {
			throw new Error('no ProxyCommand');
		}

		return option.slice('ProxyCommand='.length);
	};

	// What ssh does with ProxyCommand: expands tokens, then runs the string with the user's shell.
	const runProxyCommand = (proxyCommand: string, target: SshConnection): string[] => {
		const expanded = proxyCommand.replace(/%([%hp])/g, (_, token: string) => {
			const values: Record<string, string> = { '%': '%', 'h': target.host, 'p': String(target.port ?? 22) };

			return values[token];
		});
		const output = execFileSync('sh', ['-c', expanded], { env: fakeSshEnvironment(), encoding: 'utf8' });

		return output.split('\0').slice(0, -1);
	};

	it('starts ssh to the jump host with the same options and forwards stdio to the target', () => {
		const args = buildSshExecArguments(web2, control, 'uptime');

		expect(args.slice(-3)).toEqual(['root@10.0.0.2', '--', 'uptime']);
		expect(args).not.toContain('-J');
		expect(runProxyCommand(findProxyCommand(args), web2)).toEqual([
			...buildSshOptions(web1, control),
			'-W', '10.0.0.2:22',
			'root@203.0.113.10',
		]);
	});

	it('the jump host gets the socket of its own name', () => {
		const named: SshConnection = { ...web2, name: 'web2', jumpHost: { ...web1, name: 'web1' } };
		const args = buildSshExecArguments(named, control, 'uptime');

		expect(args).toContain('ControlPath=/repo/my-servers/.taskop/cm/web2-%C');
		expect(runProxyCommand(findProxyCommand(args), named)).toContain('ControlPath=/repo/my-servers/.taskop/cm/web1-%C');
	});

	it('keeps paths with spaces, quotes and percent signs intact', () => {
		const trickyControl: SshControl = { directory: `/Users/o'neil/my repo 100%/.taskop/cm`, persist: '60s' };

		expect(runProxyCommand(findProxyCommand(buildSshOptions(web2, trickyControl)), web2)).toEqual([
			...buildSshOptions(web1, trickyControl),
			'-W', '10.0.0.2:22',
			'root@203.0.113.10',
		]);
	});

	it('nests ProxyCommand for a chain of jump hosts', () => {
		const web3: SshConnection = { host: '10.0.1.3', port: 2200, jumpHost: web2 };
		const outerArgs = runProxyCommand(findProxyCommand(buildSshOptions(web3, control)), web3);

		expect(outerArgs).toEqual([...buildSshOptions(web2, control), '-W', '10.0.1.3:2200', 'root@10.0.0.2']);
		expect(runProxyCommand(findProxyCommand(outerArgs), web2)).toEqual([
			...buildSshOptions(web1, control),
			'-W', '10.0.0.2:22',
			'root@203.0.113.10',
		]);
	});

	it('lists jump hosts from the outermost one', () => {
		expect(collectJumpHosts({ host: '10.0.1.3', jumpHost: web2 })).toEqual([web1, web2]);
		expect(collectJumpHosts(web1)).toEqual([]);
	});

	it('passes the same options through rsync -e', async () => {
		const argsFile = path.join(fakeSshDirectory, 'rsync-args');
		const rsyncControl: SshControl = { directory: `/Users/o'neil/my repo/.taskop/cm`, persist: '60s' };
		const target = buildSshRsyncTarget(web2, rsyncControl, '/root/app/dumps');

		spawnSync('rsync', buildRsyncArguments(fakeSshDirectory, target), { env: { ...fakeSshEnvironment(), TASKOP_ARGS_FILE: argsFile } });

		const args = (await readFile(argsFile, 'utf8')).split('\0');
		const options = buildSshOptions(web2, rsyncControl);

		expect(args.slice(0, options.length)).toEqual(options);
		// rsync 3.x splits the destination into `-l root 10.0.0.2` for the remote shell, openrsync (macOS) keeps it whole;
		// the remote command starts with its own `rsync`
		expect([['root@10.0.0.2'], ['-l', 'root', '10.0.0.2']]).toContainEqual(args.slice(options.length, args.indexOf('rsync')));
	});
});

describe('buildSshControlArguments', () => {
	it('closes the control socket of the host', () => {
		expect(buildSshControlArguments(web1, control.directory, 'exit')).toEqual([
			'-O', 'exit',
			'-o', `ControlPath=${controlPath}`,
			'-p', '2222',
			'root@203.0.113.10',
		]);
	});

	it('checks the master of the same socket', () => {
		expect(buildSshControlArguments(web1, control.directory, 'check').slice(0, 3)).toEqual(['-O', 'check', '-o']);
	});
});

describe('control socket path', () => {
	it('accepts a short directory and rejects a long one', () => {
		expect(fitsSocketPath('/repo/my-servers/.taskop/cm')).toBe(true);
		expect(fitsSocketPath(`/${'x'.repeat(MaxSocketPathLength - 50)}`)).toBe(false);
	});

	it('counts the name of the host in front of the hash', () => {
		const directory = `/${'x'.repeat(MaxSocketPathLength - 70)}`;

		expect(fitsSocketPath(directory)).toBe(true);
		expect(fitsSocketPath(directory, 'edge-gateway-'.length)).toBe(false);
		expect(resolveControlDirectory(directory, 'edge-gateway-'.length)).not.toBe(directory);
	});

	it('keeps the preferred directory when it fits', () => {
		expect(resolveControlDirectory('/repo/.taskop/cm')).toBe('/repo/.taskop/cm');
	});

	it('falls back to a short temporary directory', () => {
		const tooLong = `/Users/someone/${'very-long-project-path/'.repeat(4)}my-servers/.taskop/cm`;
		const fallback = resolveControlDirectory(tooLong);

		expect(fallback).not.toBe(tooLong);
		expect(fitsSocketPath(fallback)).toBe(true);
		expect(fallback).toContain(`taskop-cm-${os.userInfo().uid}`);
	});
});

describe('buildSshRsyncTarget', () => {
	it('syncs the contents of a directory over ssh with the same options', () => {
		const target = buildSshRsyncTarget(web2, control, '/root/app/dumps');

		expect(target.destination).toBe('root@10.0.0.2:/root/app/dumps');
		expect(buildRsyncArguments('./dumps', target)).toEqual([
			'-az',
			'--itemize-changes',
			'-e', target.remoteShell,
			'--',
			'./dumps/',
			'root@10.0.0.2:/root/app/dumps/',
		]);
	});

	it('runs the remote rsync through sudo -n with become', () => {
		const target = buildSshRsyncTarget({ host: '192.168.1.10', user: 'deploy', become: true }, control, '/opt/app');

		expect(buildRsyncArguments('./app', target)).toEqual(expect.arrayContaining(['--rsync-path', 'sudo -n rsync']));
	});

	// openrsync and rsync before 3.2.4 hand the path to the shell of the host unquoted: `/tmp/a;touch x` runs `touch`
	it.each([
		['a space', '/srv/my app'],
		['a command', '/tmp/a;touch x'],
		['a substitution', '/tmp/$(id)'],
		['a quote', `/tmp/it's`],
		['a home directory', '~/app'],
		['an option', '-e sh'],
		['a newline', '/tmp/a\nb'],
	])('refuses a remote path with %s', (_, remoteDirectory) => {
		expect(() => buildSshRsyncTarget(web2, control, remoteDirectory))
			.toThrow(expect.objectContaining({ code: 'core.rsync.unsafe-path', details: { path: remoteDirectory } }));
	});

	it('keeps an ordinary remote path', () => {
		expect(() => assertRsyncRemotePath('/root/app-data/.taskop-staging/v1.2_x+y@z=1,2:3%')).not.toThrow();
	});
});

describe('assertSshEndpoint', () => {
	it.each([
		['an option as the host', { host: '-oProxyCommand=touch x' }],
		['an option as the user', { host: '10.0.0.1', user: '-oProxyCommand=touch x' }],
		['a space', { host: '10.0.0.1 -p 1' }],
		['a newline', { host: '10.0.0.1\n' }],
		['an empty host', { host: '' }],
	])('refuses %s', (_, endpoint) => {
		expect(() => assertSshEndpoint(endpoint)).toThrow(expect.objectContaining({ code: 'core.ssh.unsafe-endpoint' }));
	});

	it.each([
		['an IPv4 address', { host: '10.0.0.1', user: 'root' }],
		['a name', { host: 'web1.example.com' }],
		['an IPv6 address', { host: 'fe80::1%eth0', user: 'deploy-bot' }],
	])('keeps %s', (_, endpoint) => {
		expect(() => assertSshEndpoint(endpoint)).not.toThrow();
	});
});

describe('buildSshOptions without multiplexing', () => {
	it('opens a connection of its own, while the jump host keeps its shared one', () => {
		const options = buildSshOptions(web2, control, { multiplex: false });
		const ownOptions = options.filter((option) => !option.startsWith('ProxyCommand='));

		expect(options.slice(0, 4)).toEqual(['-o', 'ControlMaster=no', '-o', 'ControlPath=none']);
		expect(ownOptions.join(' ')).not.toContain('ControlPersist');
		expect(options.find((option) => option.startsWith('ProxyCommand='))).toContain('ControlMaster=auto');
	});
});

import { execFileSync, spawnSync } from 'node:child_process';

import { describe, expect, it } from 'vitest';

import * as commands from './commands/catalog.ts';
import { RawShell, rawShell, toScript } from './shell/index.ts';
import { matches } from './testing.ts';

import type { Command, OnePasswordAuth } from './index.ts';

const ForbiddenPrograms = ['jq', 'yq', 'python', 'python3', 'perl', 'ruby', 'node'];

const ServiceAccount: OnePasswordAuth = { kind: 'service-account', serviceAccount: { tokenFile: '/etc/op/token' } };

// Sample arguments per command: only `build` knows how to make its script.
const samples: Record<keyof typeof commands, () => RawShell> = {
	aptGetInstall: () => commands.aptGetInstall.build(['curl']),
	aptGetUpdate: () => commands.aptGetUpdate.build(),
	aptGetUpgrade: () => commands.aptGetUpgrade.build('dist-upgrade'),
	aptUpdateAge: () => commands.aptUpdateAge.build(),
	aptUpgradeSimulation: () => commands.aptUpgradeSimulation.build('upgrade'),
	curlDownload: () => commands.curlDownload.build({ url: 'https://example.com/key.asc', path: '/etc/apt/keyrings/a.asc' }),
	opConnectHeartbeat: () => commands.opConnectHeartbeat.build('http://127.0.0.1:8080'),
	opInject: () => commands.opInject.build({ auth: ServiceAccount, output: '/srv/app.env', mode: '0600', owner: 'deploy' }),
	opMissingReferences: () => commands.opMissingReferences.build({ auth: ServiceAccount, references: ['op://Vault/Db/url'] }),
	opRead: () => commands.opRead.build('op://Vault/Db/url'),
	opRun: () => commands.opRun.build({ auth: ServiceAccount, envFile: 'A=op://Vault/Db/url\n', command: rawShell`printenv A` }),
	opWhoami: () => commands.opWhoami.build(ServiceAccount),
	duSize: () => commands.duSize.build('/srv/app'),
	fileContentHash: () => commands.fileContentHash.build({ path: '/srv/app', exclude: ['cache'] }),
	tarArchive: () => commands.tarArchive.build({ path: '/srv/app', exclude: ['cache'] }),
	tarCheck: () => commands.tarCheck.build('/tmp/app.tar.gz'),
	curlHttpStatus: () => commands.curlHttpStatus.build('http://127.0.0.1:8080/heartbeat'),
	tcpConnect: () => commands.tcpConnect.build({ host: '127.0.0.1', port: 8080 }),
	dpkgQueryInstalled: () => commands.dpkgQueryInstalled.build(['curl']),
	df: () => commands.df.build('/'),
	dockerComposeConfig: () => commands.dockerComposeConfig.build({ projectDirectory: '/srv/app' }),
	dockerComposeConfigHashes: () => commands.dockerComposeConfigHashes.build({ projectDirectory: '/srv/app' }),
	dockerComposeContainers: () => commands.dockerComposeContainers.build({ projectDirectory: '/srv/app' }),
	dockerComposeDryRun: () => commands.dockerComposeDryRun.build({ projectDirectory: '/srv/app', pull: 'missing' }),
	dockerComposeExec: () => commands.dockerComposeExec.build({ projectDirectory: '/srv/app', service: 'db', command: ['psql'] }),
	dockerComposeRestart: () => commands.dockerComposeRestart.build({ projectDirectory: '/srv/app', services: ['api'] }),
	dockerComposeUp: () => commands.dockerComposeUp.build({ projectDirectory: '/srv/app', waitSeconds: 60 }),
	dockerImageIds: () => commands.dockerImageIds.build(['postgres:16']),
	dockerLogin: () => commands.dockerLogin.build('registry.example.com'),
	dockerLoginCheck: () => commands.dockerLoginCheck.build('registry.example.com'),
	dockerPublishedPorts: () => commands.dockerPublishedPorts.build(),
	dockerRegistryImages: () => commands.dockerRegistryImages.build({ projectDirectory: '/srv/app' }),
	dockerRun: () => commands.dockerRun.build({ image: 'alpine', command: ['true'], secretEnvNames: ['TOKEN'] }),
	dockerComposeVersion: () => commands.dockerComposeVersion.build(),
	dockerInfo: () => commands.dockerInfo.build(),
	dockerInspect: () => commands.dockerInspect.build(['api']),
	dockerPs: () => commands.dockerPs.build(),
	dpkgArchitecture: () => commands.dpkgArchitecture.build(),
	directoryEnsure: () => commands.directoryEnsure.build({ path: '/srv', mode: '0755', owner: 'deploy' }),
	directoryState: () => commands.directoryState.build('/srv'),
	fileHashes: () => commands.fileHashes.build({ directory: '/srv', paths: ['a'] }),
	fileNotEmpty: () => commands.fileNotEmpty.build('/etc/hostname'),
	fileReadable: () => commands.fileReadable.build('/etc/hostname'),
	fileRemove: () => commands.fileRemove.build('/tmp/a'),
	fileReplace: () => commands.fileReplace.build({ source: '/tmp/a', target: '/tmp/b', backup: '/tmp/b.bak' }),
	filesCopy: () => commands.filesCopy.build({ from: '/srv', to: '/tmp/s', paths: ['a'] }),
	fileState: () => commands.fileState.build('/etc/hostname'),
	filesMove: () => commands.filesMove.build({ from: '/tmp/s', to: '/srv', paths: ['a'], owner: 'deploy', ownedDirectories: ['/a'] }),
	fileWrite: () => commands.fileWrite.build({ path: '/tmp/a', mode: '0600', owner: 'root', parents: true }),
	findListing: () => commands.findListing.build('/srv'),
	pathExists: () => commands.pathExists.build('/srv'),
	pathRemove: () => commands.pathRemove.build('/srv/old'),
	findmnt: () => commands.findmnt.build('/'),
	invokingUser: () => commands.invokingUser.build(),
	ipAddresses: () => commands.ipAddresses.build(),
	ipDefaultRoutes: () => commands.ipDefaultRoutes.build(),
	missingPrograms: () => commands.missingPrograms.build(['curl']),
	nproc: () => commands.nproc.build(),
	opensslCertificate: () => commands.opensslCertificate.build({ port: 443 }),
	osRelease: () => commands.osRelease.build(),
	procDeviceTreeModel: () => commands.procDeviceTreeModel.build(),
	procLoad: () => commands.procLoad.build(),
	procMeminfo: () => commands.procMeminfo.build(),
	procUptime: () => commands.procUptime.build(),
	needrestartKernel: () => commands.needrestartKernel.build(),
	readFile: () => commands.readFile.build('/etc/hostname'),
	rebootRequiredFile: () => commands.rebootRequiredFile.build(),
	ss: () => commands.ss.build(),
	systemctl: () => commands.systemctl.build([{ verb: 'enable', unit: 'cron', now: true }, { verb: 'restart', unit: 'ssh' }]),
	systemctlFailed: () => commands.systemctlFailed.build(),
	systemctlShow: () => commands.systemctlShow.build(['docker']),
	systemdDetectVirt: () => commands.systemdDetectVirt.build(),
	timedatectlShow: () => commands.timedatectlShow.build(),
	procBootId: () => commands.procBootId.build(),
	rebootMark: () => commands.rebootMark.build({ reasonsPath: '/run/reasons', reason: 'new kernel' }),
	rebootMarked: () => commands.rebootMarked.build({ reasonsPath: '/run/reasons', reason: 'new kernel' }),
	systemctlSystemRunning: () => commands.systemctlSystemRunning.build(),
	systemdRunReboot: () => commands.systemdRunReboot.build(),
	hostname: () => commands.hostname.build(),
	hostnamectlSetHostname: () => commands.hostnamectlSetHostname.build('node-1'),
	sysctlSystem: () => commands.sysctlSystem.build(),
	timedatectlSetNtp: () => commands.timedatectlSetNtp.build(true),
	timedatectlSetTimezone: () => commands.timedatectlSetTimezone.build('Europe/Berlin'),
	ufwAllow: () => commands.ufwAllow.build(['2222/tcp']),
	ufwDefault: () => commands.ufwDefault.build({ policy: 'deny', direction: 'incoming' }),
	ufwDefaults: () => commands.ufwDefaults.build(),
	ufwDelete: () => commands.ufwDelete.build(['allow', '22/tcp']),
	ufwEnable: () => commands.ufwEnable.build(),
	ufwShowAdded: () => commands.ufwShowAdded.build(),
	ufwStatus: () => commands.ufwStatus.build(),
	uname: () => commands.uname.build(),
	useradd: () => commands.useradd.build({ name: 'deploy', shell: '/bin/bash', groups: ['docker'] }),
	usermod: () => commands.usermod.build({ name: 'deploy', groups: ['docker'], shell: '/bin/bash' }),
	userState: () => commands.userState.build('deploy'),
};

const programPattern = (program: string): RegExp => new RegExp(String.raw`(?:^|[\s;|&(])${program}(?:\s|$)`);

const catalog = Object.entries(commands) as [keyof typeof commands, Command<never, unknown>][];

describe('the commands of the package', () => {
	it.each(catalog)('%s uses no forbidden program', (name) => {
		const script = samples[name]().text;

		expect(ForbiddenPrograms.filter((program) => programPattern(program).test(script))).toEqual([]);
	});

	it.each(catalog)('%s declares a readable name', (_, command) => {
		expect(command.name).not.toBe('');
		expect(command.signature).not.toBe('');
	});

	it.each(catalog)('%s is found by `matches` without arguments', (name, command) => {
		expect(matches(command)(samples[name]().text)).toBe(true);
	});

	it('a command with another script without an option is found by `matches` too', () => {
		expect(matches(commands.fileReplace)(commands.fileReplace.build({ source: '/tmp/a', target: '/tmp/b' }).text)).toBe(true);
		expect(matches(commands.fileWrite)(commands.fileWrite.build({ path: '/tmp/a' }).text)).toBe(true);
	});
});

//// What runs

type ShellName = 'bash' | 'dash';

const Shells: readonly ShellName[] = ['bash', 'dash'];

// process substitution: the transports run every script in bash
const BashOnlyCommands: ReadonlySet<keyof typeof commands> = new Set(['opRun']);

const isInstalled = (shell: ShellName): boolean => {
	try {
		execFileSync(shell, ['-c', 'true'], { stdio: 'ignore' });

		return true;
	} catch {
		return false;
	}
};

// The same command with each value replaced by a marker that would run and break the parse if it became code.
const withMarkers = (shell: RawShell, newline: string): RawShell => new RawShell(
	shell.parts.map((part, index) => (part.kind === 'value' ? { ...part, value: `m${index}$(touch pwned)'"${newline}#` } : part)),
	shell.unescaped,
);

// Without a newline in the values, the prologue is the first line.
const bodyOf = (script: string, shell: RawShell): string => (
	shell.parts.some((part) => part.kind !== 'code') ? script.slice(script.indexOf('\n') + 1) : script
);

describe('the scripts of the commands', () => {
	it.each(catalog)('%s keeps every value out of the code it runs', (name) => {
		const marked = withMarkers(samples[name](), '');

		expect(bodyOf(toScript(marked), marked)).not.toMatch(/m\d+\$\(touch/);
	});

	it.each(Shells.filter(isInstalled))('every script parses in %s with hostile values', (shell) => {
		const failed = catalog.map(([name]) => name).filter((name) => {
			if (shell !== 'bash' && BashOnlyCommands.has(name)) {
				return false;
			}

			return spawnSync(shell, ['-n', '-c', toScript(withMarkers(samples[name](), '\n'))]).status !== 0;
		});

		expect(failed).toEqual([]);
	// a process per command: slow when the tests of every package run at once
	}, 30_000);
});

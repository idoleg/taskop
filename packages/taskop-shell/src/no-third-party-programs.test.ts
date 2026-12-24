import { describe, expect, it } from 'vitest';

import * as commands from './commands/catalog.ts';
import { rawShell } from './shell/index.ts';

import type { Command, OnePasswordAuth } from './index.ts';

const ForbiddenPrograms = ['jq', 'yq', 'python', 'python3', 'perl', 'ruby', 'node'];

const ServiceAccount: OnePasswordAuth = { kind: 'service-account', serviceAccount: { tokenFile: '/etc/op/token' } };

// Sample arguments per command: only `build` knows how to make its text.
const samples: Record<keyof typeof commands, () => string> = {
	aptGetInstall: () => commands.aptGetInstall.build(['curl']).text,
	aptGetUpdate: () => commands.aptGetUpdate.build().text,
	aptGetUpgrade: () => commands.aptGetUpgrade.build('dist-upgrade').text,
	aptUpdateAge: () => commands.aptUpdateAge.build().text,
	aptUpgradeSimulation: () => commands.aptUpgradeSimulation.build('upgrade').text,
	curlDownload: () => commands.curlDownload.build({ url: 'https://example.com/key.asc', path: '/etc/apt/keyrings/a.asc' }).text,
	opConnectHeartbeat: () => commands.opConnectHeartbeat.build('http://127.0.0.1:8080').text,
	opInject: () => commands.opInject.build({ auth: ServiceAccount, output: '/srv/app.env', mode: '0600', owner: 'deploy' }).text,
	opMissingReferences: () => commands.opMissingReferences.build({ auth: ServiceAccount, references: ['op://Vault/Db/url'] }).text,
	opRead: () => commands.opRead.build('op://Vault/Db/url').text,
	opRun: () => commands.opRun.build({ auth: ServiceAccount, envFile: 'A=op://Vault/Db/url\n', command: rawShell`printenv A` }).text,
	opWhoami: () => commands.opWhoami.build(ServiceAccount).text,
	duSize: () => commands.duSize.build('/srv/app').text,
	fileContentHash: () => commands.fileContentHash.build({ path: '/srv/app', exclude: ['cache'] }).text,
	tarArchive: () => commands.tarArchive.build({ path: '/srv/app', exclude: ['cache'] }).text,
	tarCheck: () => commands.tarCheck.build('/tmp/app.tar.gz').text,
	curlHttpStatus: () => commands.curlHttpStatus.build('http://127.0.0.1:8080/heartbeat').text,
	tcpConnect: () => commands.tcpConnect.build({ host: '127.0.0.1', port: 8080 }).text,
	dpkgQueryInstalled: () => commands.dpkgQueryInstalled.build(['curl']).text,
	df: () => commands.df.build('/').text,
	dockerComposeConfig: () => commands.dockerComposeConfig.build({ projectDirectory: '/srv/app' }).text,
	dockerComposeConfigHashes: () => commands.dockerComposeConfigHashes.build({ projectDirectory: '/srv/app' }).text,
	dockerComposeContainers: () => commands.dockerComposeContainers.build({ projectDirectory: '/srv/app' }).text,
	dockerComposeDryRun: () => commands.dockerComposeDryRun.build({ projectDirectory: '/srv/app', pull: 'missing' }).text,
	dockerComposeExec: () => commands.dockerComposeExec.build({ projectDirectory: '/srv/app', service: 'db', command: ['psql'] }).text,
	dockerComposeRestart: () => commands.dockerComposeRestart.build({ projectDirectory: '/srv/app', services: ['api'] }).text,
	dockerComposeUp: () => commands.dockerComposeUp.build({ projectDirectory: '/srv/app', waitSeconds: 60 }).text,
	dockerImageIds: () => commands.dockerImageIds.build(['postgres:16']).text,
	dockerLogin: () => commands.dockerLogin.build('registry.example.com').text,
	dockerLoginCheck: () => commands.dockerLoginCheck.build('registry.example.com').text,
	dockerPublishedPorts: () => commands.dockerPublishedPorts.build().text,
	dockerRegistryImages: () => commands.dockerRegistryImages.build({ projectDirectory: '/srv/app' }).text,
	dockerRun: () => commands.dockerRun.build({ image: 'alpine', command: ['true'], secretEnvNames: ['TOKEN'] }).text,
	dockerComposeVersion: () => commands.dockerComposeVersion.build().text,
	dockerInfo: () => commands.dockerInfo.build().text,
	dockerInspect: () => commands.dockerInspect.build(['api']).text,
	dockerPs: () => commands.dockerPs.build().text,
	dpkgArchitecture: () => commands.dpkgArchitecture.build().text,
	directoryEnsure: () => commands.directoryEnsure.build({ path: '/srv', mode: '0755', owner: 'deploy' }).text,
	directoryState: () => commands.directoryState.build('/srv').text,
	fileHashes: () => commands.fileHashes.build({ directory: '/srv', paths: ['a'] }).text,
	fileNotEmpty: () => commands.fileNotEmpty.build('/etc/hostname').text,
	fileReadable: () => commands.fileReadable.build('/etc/hostname').text,
	fileRemove: () => commands.fileRemove.build('/tmp/a').text,
	fileReplace: () => commands.fileReplace.build({ source: '/tmp/a', target: '/tmp/b', backup: '/tmp/b.bak' }).text,
	filesCopy: () => commands.filesCopy.build({ from: '/srv', to: '/tmp/s', paths: ['a'] }).text,
	fileState: () => commands.fileState.build('/etc/hostname').text,
	filesMove: () => commands.filesMove.build({ from: '/tmp/s', to: '/srv', paths: ['a'], owner: 'deploy', ownedDirectories: ['/a'] }).text,
	fileWrite: () => commands.fileWrite.build({ path: '/tmp/a', mode: '0600', owner: 'root', parents: true }).text,
	findListing: () => commands.findListing.build('/srv').text,
	pathExists: () => commands.pathExists.build('/srv').text,
	pathRemove: () => commands.pathRemove.build('/srv/old').text,
	findmnt: () => commands.findmnt.build('/').text,
	invokingUser: () => commands.invokingUser.build().text,
	ipAddresses: () => commands.ipAddresses.build().text,
	ipDefaultRoutes: () => commands.ipDefaultRoutes.build().text,
	missingPrograms: () => commands.missingPrograms.build(['curl']).text,
	nproc: () => commands.nproc.build().text,
	opensslCertificate: () => commands.opensslCertificate.build({ port: 443 }).text,
	osRelease: () => commands.osRelease.build().text,
	procDeviceTreeModel: () => commands.procDeviceTreeModel.build().text,
	procLoad: () => commands.procLoad.build().text,
	procMeminfo: () => commands.procMeminfo.build().text,
	procUptime: () => commands.procUptime.build().text,
	needrestartKernel: () => commands.needrestartKernel.build().text,
	readFile: () => commands.readFile.build('/etc/hostname').text,
	rebootRequiredFile: () => commands.rebootRequiredFile.build().text,
	ss: () => commands.ss.build().text,
	systemctl: () => commands.systemctl.build([{ verb: 'enable', unit: 'cron', now: true }, { verb: 'restart', unit: 'ssh' }]).text,
	systemctlFailed: () => commands.systemctlFailed.build().text,
	systemctlShow: () => commands.systemctlShow.build(['docker']).text,
	systemdDetectVirt: () => commands.systemdDetectVirt.build().text,
	timedatectlShow: () => commands.timedatectlShow.build().text,
	procBootId: () => commands.procBootId.build().text,
	rebootMark: () => commands.rebootMark.build({ reasonsPath: '/run/reasons', reason: 'new kernel' }).text,
	rebootMarked: () => commands.rebootMarked.build({ reasonsPath: '/run/reasons', reason: 'new kernel' }).text,
	systemctlSystemRunning: () => commands.systemctlSystemRunning.build().text,
	systemdRunReboot: () => commands.systemdRunReboot.build().text,
	hostname: () => commands.hostname.build().text,
	hostnamectlSetHostname: () => commands.hostnamectlSetHostname.build('node-1').text,
	sysctlSystem: () => commands.sysctlSystem.build().text,
	timedatectlSetNtp: () => commands.timedatectlSetNtp.build(true).text,
	timedatectlSetTimezone: () => commands.timedatectlSetTimezone.build('Europe/Berlin').text,
	ufwAllow: () => commands.ufwAllow.build(['2222/tcp']).text,
	ufwDefault: () => commands.ufwDefault.build({ policy: 'deny', direction: 'incoming' }).text,
	ufwDefaults: () => commands.ufwDefaults.build().text,
	ufwDelete: () => commands.ufwDelete.build(['allow', '22/tcp']).text,
	ufwEnable: () => commands.ufwEnable.build().text,
	ufwShowAdded: () => commands.ufwShowAdded.build().text,
	ufwStatus: () => commands.ufwStatus.build().text,
	uname: () => commands.uname.build().text,
	useradd: () => commands.useradd.build({ name: 'deploy', shell: '/bin/bash', groups: ['docker'] }).text,
	usermod: () => commands.usermod.build({ name: 'deploy', groups: ['docker'], shell: '/bin/bash' }).text,
	userState: () => commands.userState.build('deploy').text,
};

const programPattern = (program: string): RegExp => new RegExp(String.raw`(?:^|[\s;|&(])${program}(?:\s|$)`);

const catalog = Object.entries(commands) as [keyof typeof commands, Command<never, unknown>][];

describe('the commands of the package', () => {
	it.each(catalog)('%s uses no forbidden program', (name) => {
		const script = samples[name]();

		expect(ForbiddenPrograms.filter((program) => programPattern(program).test(script))).toEqual([]);
	});

	it.each(catalog)('%s declares a readable name', (_, command) => {
		expect(command.name).not.toBe('');
		expect(command.signature).not.toBe('');
	});
});

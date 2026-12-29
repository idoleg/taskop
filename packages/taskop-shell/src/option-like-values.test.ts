import { describe, expect, it } from 'vitest';

import * as commands from './commands/catalog.ts';
import type { RawShell } from './shell/index.ts';

import type { OnePasswordAuth } from './index.ts';

const Value = '-x';
const ValuePath = `${Value}/file`;

const Project = { projectDirectory: '/srv/app' };
const ServiceAccount: OnePasswordAuth = { kind: 'service-account', serviceAccount: { tokenFile: Value } };
const Connect: OnePasswordAuth = { kind: 'connect', connect: { url: Value, tokenFile: Value } };

// Every command of the catalog, given values that look like an option. An empty list: no value of the caller is an
// operand after which `--` could go (none at all, the value of an option, a fixed set of words, a test of the shell).
const Scripts: Record<keyof typeof commands, readonly RawShell[]> = {
	aptGetInstall: [commands.aptGetInstall.build([Value])],
	aptGetUpdate: [],
	aptGetUpgrade: [],
	aptUpdateAge: [],
	aptUpgradeSimulation: [],
	curlDownload: [commands.curlDownload.build({ url: Value, path: ValuePath, mode: Value })],
	curlHttpStatus: [commands.curlHttpStatus.build(Value)],
	df: [commands.df.build(Value)],
	directoryEnsure: [commands.directoryEnsure.build({ path: Value, mode: Value, owner: Value })],
	directoryState: [commands.directoryState.build(Value)],
	dockerComposeConfig: [],
	dockerComposeConfigHashes: [],
	dockerComposeContainers: [commands.dockerComposeContainers.build(Project)],
	dockerComposeDryRun: [],
	dockerComposeExec: [commands.dockerComposeExec.build({ ...Project, service: Value, command: ['true'] })],
	dockerComposeRestart: [commands.dockerComposeRestart.build({ ...Project, services: [Value] })],
	dockerComposeUp: [commands.dockerComposeUp.build({ ...Project, services: [Value] })],
	dockerComposeVersion: [],
	dockerImageIds: [commands.dockerImageIds.build([Value])],
	dockerInfo: [],
	dockerInspect: [commands.dockerInspect.build([Value])],
	dockerLogin: [commands.dockerLogin.build(Value)],
	dockerLoginCheck: [],
	dockerPs: [],
	dockerPublishedPorts: [],
	dockerRegistryImages: [commands.dockerRegistryImages.build(Project)],
	dockerRun: [commands.dockerRun.build({ image: Value })],
	dpkgArchitecture: [],
	dpkgQueryInstalled: [commands.dpkgQueryInstalled.build([Value])],
	duSize: [commands.duSize.build(Value)],
	fileContentHash: [commands.fileContentHash.build({ path: `${Value}/${Value}`, exclude: [Value] })],
	fileHashes: [commands.fileHashes.build({ directory: Value, paths: [Value] })],
	fileNotEmpty: [],
	fileReadable: [],
	fileRemove: [commands.fileRemove.build(Value)],
	fileReplace: [commands.fileReplace.build({ source: Value, target: ValuePath, backup: Value })],
	filesCopy: [commands.filesCopy.build({ from: Value, to: ValuePath, paths: [Value] })],
	filesMove: [commands.filesMove.build({ from: Value, to: ValuePath, paths: [Value], owner: Value, ownedDirectories: [Value] })],
	fileState: [commands.fileState.build(Value)],
	fileWrite: [commands.fileWrite.build({ path: ValuePath, mode: Value, owner: Value, parents: true })],
	findListing: [],
	findmnt: [],
	hostname: [],
	hostnamectlSetHostname: [commands.hostnamectlSetHostname.build(Value)],
	invokingUser: [],
	ipAddresses: [],
	ipDefaultRoutes: [],
	missingPrograms: [],
	needrestartKernel: [],
	nproc: [],
	opConnectHeartbeat: [commands.opConnectHeartbeat.build(Value)],
	opensslCertificate: [],
	opInject: [commands.opInject.build({ auth: ServiceAccount, output: ValuePath, mode: Value, owner: Value })],
	opMissingReferences: [commands.opMissingReferences.build({ auth: ServiceAccount, references: [Value] })],
	opRead: [commands.opRead.build(Value)],
	opRun: [],
	opWhoami: [commands.opWhoami.build(ServiceAccount), commands.opWhoami.build(Connect)],
	osRelease: [],
	pathExists: [],
	pathRemove: [commands.pathRemove.build(Value)],
	procBootId: [],
	procDeviceTreeModel: [],
	procLoad: [],
	procMeminfo: [],
	procUptime: [],
	readFile: [commands.readFile.build(Value)],
	rebootMark: [],
	rebootMarked: [commands.rebootMarked.build({ reasonsPath: Value, reason: Value })],
	rebootRequiredFile: [],
	ss: [],
	sysctlSystem: [],
	systemctl: [commands.systemctl.build([{ verb: 'enable', unit: Value, now: true }, { verb: 'restart', unit: Value }])],
	systemctlFailed: [],
	systemctlShow: [commands.systemctlShow.build([Value])],
	systemctlSystemRunning: [],
	systemdDetectVirt: [],
	systemdRunReboot: [],
	tarArchive: [commands.tarArchive.build({ path: `${Value}/${Value}`, exclude: [Value] })],
	tarCheck: [],
	tcpConnect: [],
	timedatectlSetNtp: [],
	timedatectlSetTimezone: [commands.timedatectlSetTimezone.build(Value)],
	timedatectlShow: [],
	ufwAllow: [],
	ufwDefault: [],
	ufwDefaults: [],
	ufwDelete: [],
	ufwEnable: [],
	ufwShowAdded: [],
	ufwStatus: [],
	uname: [],
	useradd: [commands.useradd.build({ name: Value })],
	usermod: [commands.usermod.build({ name: Value, groups: ['docker'] })],
	userState: [commands.userState.build(Value)],
};

const scripts = Object.entries(Scripts).flatMap(([name, shells]) => shells.map(({ text }) => ({ name, text })));

const CommandSeparatorPattern = /\n|;|&&|\|\|?|\$\(/;
const SingleQuotedPattern = /'[^']*'/g;
// no options in them: a loop, a test, and `printf` with its format first
const NoOptionsPattern = /^\s*(?:if )?(?:\[|exit|for|printf|test)\s/;
// neither the value of an option nor the file of a redirect is an operand
const OptionValuePattern = /\s(?:-C|-name|-o|--exclude|--username|[<>]+) \S+/g;
// the value itself, a variable of the script (the temporary files are its own), or the quote before a cut `$(…)`
const OperandPattern = /\s(?:-x(?=[\s)"/]|$)|"?\$\{?(?!manifest|rendered)\w|"$)/;
const EndOfOptionsPattern = /\s--(?:\s|$)/;
const EndOfOptionsBeforeOperand = / --(?= [-"$])/g;

const commandsWithOperand = (text: string): string[] => text
	.replaceAll(SingleQuotedPattern, `''`)
	.split(CommandSeparatorPattern)
	.filter((command) => !NoOptionsPattern.test(command))
	.map((command) => command.replaceAll(OptionValuePattern, ''))
	.filter((command) => OperandPattern.test(command));

const withoutEndOfOptions = (text: string): string[] => commandsWithOperand(text)
	.filter((command) => !EndOfOptionsPattern.test(command.slice(0, command.search(OperandPattern))));

describe('a value that starts with `-`', () => {
	it.each(scripts)('$name puts it after `--`', ({ text }) => {
		expect(commandsWithOperand(text)).not.toEqual([]);
		expect(withoutEndOfOptions(text)).toEqual([]);
	});

	it.each(scripts)('$name: the check above notices every missing `--`', ({ text }) => {
		const mutants = [...text.matchAll(EndOfOptionsBeforeOperand)]
			.map(({ 0: { length }, index }) => text.slice(0, index) + text.slice(index + length));

		expect(mutants).not.toEqual([]);
		expect(mutants.filter((mutant) => withoutEndOfOptions(mutant).length === 0)).toEqual([]);
	});

	it.each(['rm -x', 'cat -- -x | grep -x', 'rm "$path"', 'rm ${path}'])('the check notices %s', (text) => {
		expect(withoutEndOfOptions(text)).not.toEqual([]);
	});
});

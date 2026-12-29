import { describe, expect, it } from 'vitest';

import * as commands from './commands/catalog.ts';
import type { RawShell } from './shell/index.ts';

import type { OnePasswordAuth } from './index.ts';

const Value = '-x';
const ValuePath = `${Value}/file`;

const Project = { projectDirectory: '/srv/app' };
const Auth: OnePasswordAuth = { kind: 'service-account', serviceAccount: { tokenFile: Value } };

// The commands with an operand that may come from outside the config, each given a value that looks like an option.
const Scripts: Readonly<Record<string, RawShell>> = {
	aptGetInstall: commands.aptGetInstall.build([Value]),
	curlDownload: commands.curlDownload.build({ url: Value, path: ValuePath, mode: Value }),
	curlHttpStatus: commands.curlHttpStatus.build(Value),
	dockerComposeExec: commands.dockerComposeExec.build({ ...Project, service: Value, command: ['true'] }),
	dockerComposeRestart: commands.dockerComposeRestart.build({ ...Project, services: [Value] }),
	dockerComposeUp: commands.dockerComposeUp.build({ ...Project, services: [Value] }),
	dockerComposeContainers: commands.dockerComposeContainers.build(Project),
	dockerImageIds: commands.dockerImageIds.build([Value]),
	dockerInspect: commands.dockerInspect.build([Value]),
	dockerLogin: commands.dockerLogin.build(Value),
	dockerRegistryImages: commands.dockerRegistryImages.build(Project),
	dockerRun: commands.dockerRun.build({ image: Value }),
	dpkgQueryInstalled: commands.dpkgQueryInstalled.build([Value]),
	filesMove: commands.filesMove.build({ from: Value, to: ValuePath, paths: [Value], owner: Value, ownedDirectories: [Value] }),
	hostnamectlSetHostname: commands.hostnamectlSetHostname.build(Value),
	opConnectHeartbeat: commands.opConnectHeartbeat.build(Value),
	opInject: commands.opInject.build({ auth: Auth, output: ValuePath, mode: Value, owner: Value }),
	opMissingReferences: commands.opMissingReferences.build({ auth: Auth, references: [Value] }),
	opRead: commands.opRead.build(Value),
	systemctl: commands.systemctl.build([{ verb: 'enable', unit: Value, now: true }, { verb: 'restart', unit: Value }]),
	timedatectlSetTimezone: commands.timedatectlSetTimezone.build(Value),
	useradd: commands.useradd.build({ name: Value }),
	usermod: commands.usermod.build({ name: Value, groups: ['docker'] }),
	userState: commands.userState.build(Value),
};

const CommandSeparatorPattern = /\n|;|&&|\|\||\$\(/;
const SingleQuotedPattern = /'[^']*'/g;
// no options in them: a loop, a test, and `printf` with its format first
const NoOptionsPattern = /^\s*(?:for|\[|printf)\s/;
// the value of an option is no operand
const OutputOptionPattern = /\s-o \S+/g;
// the value itself, or the variable a script keeps it in
const OperandPattern = /\s(?:-x(?=[\s)"/]|$)|"?\$(?:file|ids|image|reference)\b)/;
const EndOfOptionsPattern = /\s--(?:\s|$)/;

const commandsWithOperand = (text: string): string[] => text
	.replaceAll(SingleQuotedPattern, `''`)
	.split(CommandSeparatorPattern)
	.filter((command) => !NoOptionsPattern.test(command))
	.map((command) => command.replaceAll(OutputOptionPattern, ''))
	.filter((command) => OperandPattern.test(command));

const withoutEndOfOptions = (text: string): string[] => commandsWithOperand(text)
	.filter((command) => !EndOfOptionsPattern.test(command.slice(0, command.search(OperandPattern))));

describe('a value that starts with `-`', () => {
	it.each(Object.entries(Scripts))('%s puts it after `--`', (_, { text }) => {
		expect(commandsWithOperand(text)).not.toEqual([]);
		expect(withoutEndOfOptions(text)).toEqual([]);
	});

	it.each(Object.entries(Scripts))('%s: the check above notices every missing `--`', (_, { text }) => {
		const [first = '', ...rest] = text.split(' -- ');
		const mutants = rest.map((_part, missing) => rest.reduce(
			(script, part, index) => `${script}${index === missing ? ' ' : ' -- '}${part}`,
			first,
		));

		expect(mutants).not.toEqual([]);
		expect(mutants.filter((mutant) => withoutEndOfOptions(mutant).length === 0)).toEqual([]);
	});
});

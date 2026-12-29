import { describe, expect, it } from 'vitest';

import * as commands from './commands/catalog.ts';
import type { RawShell } from './shell/index.ts';

import type { OnePasswordAuth } from './index.ts';

const Value = '-x';

const Project = { projectDirectory: '/srv/app' };
const Auth: OnePasswordAuth = { kind: 'service-account', serviceAccount: { tokenFile: Value } };

// The commands with an operand that may come from outside the config, each given a value that looks like an option.
const Scripts: Readonly<Record<string, RawShell>> = {
	aptGetInstall: commands.aptGetInstall.build([Value]),
	curlDownload: commands.curlDownload.build({ url: Value, path: '/tmp/file', mode: Value }),
	curlHttpStatus: commands.curlHttpStatus.build(Value),
	dockerComposeExec: commands.dockerComposeExec.build({ ...Project, service: Value, command: ['true'] }),
	dockerComposeRestart: commands.dockerComposeRestart.build({ ...Project, services: [Value] }),
	dockerComposeUp: commands.dockerComposeUp.build({ ...Project, services: [Value] }),
	dockerInspect: commands.dockerInspect.build([Value]),
	dockerLogin: commands.dockerLogin.build(Value),
	dockerRun: commands.dockerRun.build({ image: Value }),
	dpkgQueryInstalled: commands.dpkgQueryInstalled.build([Value]),
	hostnamectlSetHostname: commands.hostnamectlSetHostname.build(Value),
	opInject: commands.opInject.build({ auth: Auth, output: Value, mode: Value, owner: Value }),
	opRead: commands.opRead.build(Value),
	systemctl: commands.systemctl.build([{ verb: 'enable', unit: Value, now: true }, { verb: 'restart', unit: Value }]),
	timedatectlSetTimezone: commands.timedatectlSetTimezone.build(Value),
	useradd: commands.useradd.build({ name: Value }),
	usermod: commands.usermod.build({ name: Value, groups: ['docker'] }),
	userState: commands.userState.build(Value),
};

const CommandSeparatorPattern = /\n|;|&&|\|\||\$\(/;
const EndOfOptionsPattern = /\s--(?:\s|$)/;
const ValuePattern = /\s-x(?=[\s)"]|$)/;

describe('a value that starts with `-`', () => {
	it.each(Object.entries(Scripts))('%s puts it after `--`', (_, { text }) => {
		const withValue = text.split(CommandSeparatorPattern).filter((command) => ValuePattern.test(command));

		expect(withValue).not.toEqual([]);
		expect(withValue.filter((command) => !EndOfOptionsPattern.test(command.slice(0, command.search(ValuePattern))))).toEqual([]);
	});
});

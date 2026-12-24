import {
	dockerComposeVersion,
	dockerInfo,
	dpkgArchitecture,
	findmnt,
	invokingUser,
	ipAddresses,
	ipDefaultRoutes,
	nproc,
	osRelease,
	procDeviceTreeModel,
	procMeminfo,
	systemdDetectVirt,
	timedatectlShow,
	uname,
} from 'taskop-shell';
import type { Command } from 'taskop-shell';
import { fixture, matches } from 'taskop-shell/testing';

import type { FakeResponse, FakeTransport } from '../../services/transport/transport.fake.ts';

const FactCommands = {
	osRelease,
	uname,
	dpkgArchitecture,
	invokingUser,
	nproc,
	procMeminfo,
	systemdDetectVirt,
	procDeviceTreeModel,
	timedatectlShow,
	findmnt,
	dockerInfo,
	dockerComposeVersion,
	ipAddresses,
	ipDefaultRoutes,
} satisfies Record<string, Command<never, unknown, true>>;

/** A command `facts(ctx)` gathers a fact with, by its name in `taskop-shell`. */
export type FactCommandName = keyof typeof FactCommands;

export type FactAnswer = FakeResponse | ((script: string) => FakeResponse);

export type FactAnswers = Partial<Readonly<Record<FactCommandName, FactAnswer>>>;

// Debian 12 in a container with docker, no device tree
const ContainerAnswers: Readonly<Record<FactCommandName, FakeResponse>> = {
	osRelease: { stdout: fixture('os-release/debian') },
	uname: { stdout: fixture('uname/container') },
	dpkgArchitecture: { stdout: fixture('dpkg/architecture.arm64') },
	invokingUser: { stdout: fixture('invoking-user/root') },
	nproc: { stdout: fixture('nproc/container') },
	procMeminfo: { stdout: fixture('proc/meminfo.container') },
	systemdDetectVirt: { stdout: fixture('systemd-detect-virt/docker') },
	procDeviceTreeModel: { exitCode: 1, stderr: 'bash: line 1: /proc/device-tree/model: No such file or directory' },
	timedatectlShow: { stdout: fixture('timedatectl/show.container') },
	findmnt: { stdout: fixture('findmnt/overlay') },
	dockerInfo: { stdout: fixture('docker/info.json-desktop') },
	dockerComposeVersion: { stdout: fixture('docker-compose/version.desktop') },
	ipAddresses: { stdout: fixture('ip/addresses/container-with-docker') },
	ipDefaultRoutes: { stdout: fixture('ip/default-routes/container') },
};

/**
 * Answers every command of `facts(ctx)` with real output: Debian 12 in a container with docker, unless `answers`
 * gives another response. The rules go after the ones the transport already has, which answer first.
 */
export const answerFacts = (transport: FakeTransport, answers: FactAnswers = {}): FakeTransport =>
	(Object.entries(FactCommands) as [FactCommandName, Command<never, unknown>][]).reduce(
		(withRules, [name, command]) => withRules.on(matches(command), answers[name] ?? ContainerAnswers[name]),
		transport,
	);

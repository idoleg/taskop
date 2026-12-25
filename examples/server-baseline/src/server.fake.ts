import { createHash } from 'node:crypto';

import { answerRebootStatus, createFakeTransport } from 'taskop-core/testing';
import type { FakeTransport } from 'taskop-core/testing';
import {
	aptUpdateAge,
	aptUpgradeSimulation,
	directoryState,
	dpkgQueryInstalled,
	fileState,
	readFile,
	timedatectlShow,
	ufwDefaults,
	ufwShowAdded,
	ufwStatus,
	userState,
} from 'taskop-shell';
import { fixture, matches } from 'taskop-shell/testing';

import { SshdDropInPath, SshdHardening, Sudoers, SudoersPath } from './baseline.constants.ts';

// The outputs typed below depend on this example (its packages, user, rules, hostname); the rest are fixtures.

const UpgradeWithKernel = `Reading package lists...
Building dependency tree...
Reading state information...
Calculating upgrade...
The following NEW packages will be installed:
  linux-image-6.1.0-41-amd64
The following packages will be upgraded:
  linux-image-amd64 openssh-server tzdata
3 upgraded, 1 newly installed, 0 to remove and 0 not upgraded.
Inst linux-image-6.1.0-41-amd64 (6.1.158-1 Debian-Security:12/stable-security [amd64])
Inst linux-image-amd64 [6.1.153-1] (6.1.158-1 Debian-Security:12/stable-security [amd64])
Inst openssh-server [1:9.2p1-2+deb12u6] (1:9.2p1-2+deb12u7 Debian-Security:12/stable-security [amd64])
Inst tzdata [2025b-0+deb12u1] (2025b-0+deb12u2 Debian:12/stable [all])
`;

const ShownRules = `Added user rules (see 'ufw status' for running firewall):
ufw allow 22/tcp
ufw allow 80/tcp
ufw allow 443/tcp
`;

// `matches(hostname)` can't find `hostname; cat /etc/hostname`: its signature is followed by `;`, not a space
const HostnameScript = 'hostname;';

const HostsPath = '/etc/hosts';

const sha256 = (text: string): string => createHash('sha256').update(text).digest('hex');

// What `fileState` prints for a file with this content.
const fileStateOutput = (content: string, mode: string, owner: string): string =>
	`sha256=${sha256(content)}\nmode=${mode}\nowner=${owner}\ngroup=${owner}\n`;

// /etc/hosts as the Debian installer writes it, for a host of this name
const hostsFile = (name: string): string => `127.0.0.1\tlocalhost\n127.0.1.1\t${name}\n`;

const withHostsFile = (transport: FakeTransport, name: string): FakeTransport => transport
	.on(matches(fileState, HostsPath), { stdout: fileStateOutput(hostsFile(name), '644', 'root') })
	.on(matches(readFile, HostsPath), { stdout: hostsFile(name) });

/** A server right after it was created: Debian with old package lists, a kernel to upgrade, no sudo or ufw, no deploy user. */
export const freshServer = (): FakeTransport => answerRebootStatus(withHostsFile(
	createFakeTransport()
		.on(matches(aptUpdateAge), { stdout: fixture('apt/update-age.two-hours') })
		.on(matches(aptUpgradeSimulation), { stdout: UpgradeWithKernel })
		.on(matches(dpkgQueryInstalled), { exitCode: 1 })
		.on(HostnameScript, { stdout: 'debian\ndebian\n' })
		.on(matches(timedatectlShow), { stdout: fixture('timedatectl/show.container') })
		.on(matches(userState), { stdout: fixture('user/state/missing') }),
	'debian',
));

/** The same server after the baseline: every check of the tasks finds what they describe. */
export const configuredServer = (authorizedKeys: readonly string[]): FakeTransport => {
	const keysPath = '/home/deploy/.ssh/authorized_keys';
	const keys = authorizedKeys.map((key) => `${key}\n`).join('');

	return answerRebootStatus(withHostsFile(
		createFakeTransport()
			.on(matches(aptUpdateAge), { stdout: fixture('apt/update-age.fresh') })
			.on(matches(aptUpgradeSimulation), { stdout: fixture('apt/upgrade-simulation.nothing') })
			.on(matches(dpkgQueryInstalled), { stdout: 'sudo installed\nufw installed\n' })
			.on(HostnameScript, { stdout: 'web1\nweb1\n' })
			.on(matches(timedatectlShow), { stdout: fixture('timedatectl/show.container') })
			.on(matches(userState), { stdout: 'passwd=deploy:x:1000:1000::/home/deploy:/bin/bash\ngroup=deploy\ngroups=deploy sudo\n' })
			.on(matches(directoryState, '/home/deploy/.ssh'), { stdout: 'type=directory\nmode=700\nowner=deploy\ngroup=deploy\n' })
			.on(matches(fileState, keysPath), { stdout: fileStateOutput(keys, '600', 'deploy') })
			.on(matches(readFile, keysPath), { stdout: keys })
			.on(matches(fileState, SudoersPath), { stdout: fileStateOutput(Sudoers, '440', 'root') })
			.on(matches(readFile, SudoersPath), { stdout: Sudoers })
			.on(matches(fileState, SshdDropInPath), { stdout: fileStateOutput(SshdHardening, '644', 'root') })
			.on(matches(readFile, SshdDropInPath), { stdout: SshdHardening })
			.on(matches(ufwShowAdded), { stdout: ShownRules })
			.on(matches(ufwDefaults), { stdout: fixture('ufw/defaults.default') })
			.on(matches(ufwStatus), { stdout: fixture('ufw/status/active') }),
		'web1',
	));
};

import { needrestartKernel, readFile, rebootRequiredFile } from 'taskop-shell';
import { fixture, matches } from 'taskop-shell/testing';

import type { FakeTransport } from '../../services/transport/transport.fake.ts';

import { RebootReasonsPath } from './reboot.constants.ts';

export interface RebootStatusAnswer {
	// the mark of Debian; there is one by default when there are packages or reasons
	readonly marked?: boolean;
	// `/run/reboot-required.pkgs`
	readonly packages?: readonly string[];
	// what `reboot(ctx).require` wrote
	readonly reasons?: readonly string[];
	// needrestart finds a newer kernel; without it needrestart can't tell, as in a container
	readonly newerKernel?: boolean;
}

const lines = (values: readonly string[]): string => values.map((value) => `${value}\n`).join('');

/**
 * Answers the commands of `rebootStatus(ctx)` for the state of a host: no reboot needed by default.
 * The rules go after the ones the transport already has, which answer first.
 */
export const answerRebootStatus = (transport: FakeTransport, answer: RebootStatusAnswer = {}): FakeTransport => {
	const {
		packages = [],
		reasons = [],
		marked = packages.length > 0 || reasons.length > 0,
		newerKernel = false,
	} = answer;

	return transport
		.on(matches(rebootRequiredFile), { stdout: lines([marked ? 'required' : 'not-required', ...packages]) })
		.on(matches(readFile, RebootReasonsPath), reasons.length === 0 ? { exitCode: 2 } : { stdout: lines(reasons) })
		.on(matches(needrestartKernel), {
			stdout: fixture(newerKernel ? 'needrestart/kernel.version-upgrade' : 'needrestart/kernel.unknown'),
		});
};

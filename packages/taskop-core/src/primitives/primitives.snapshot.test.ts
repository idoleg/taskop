import { missingPrograms, needrestartKernel, ProgramNotFound, readFile, rebootRequiredFile, systemctlFailed } from 'taskop-shell';
import { fixture, matches } from 'taskop-shell/testing';
import { describe, expect, it } from 'vitest';

import { snapshotSteps } from '../runner/testing/snapshot-steps.fake.ts';
import { nonInteractive } from '../services/index.ts';
import { scriptedInteraction } from '../services/interaction/interaction.fake.ts';
import { createFakeTransport } from '../services/transport/transport.fake.ts';
import type { FakeResponse, FakeTransport } from '../services/transport/transport.fake.ts';

import { answerFacts } from './facts/facts-host.fake.ts';
import { facts } from './facts/index.ts';
import { programs } from './programs/index.ts';
import { reboot, RebootReasonsPath } from './reboot/index.ts';

// The primitives built on the commands of `taskop-shell`: what they send to the host.

//// facts

describe('facts', () => {
	it('a container with docker', async () => {
		const snapshot = await snapshotSteps(async (ctx) => facts(ctx), { transport: answerFacts(createFakeTransport()) });

		await expect(snapshot.text).toMatchFileSnapshot('__snapshots__/facts.container.snap.txt');
	});

	// the board, the user and the network of a Raspberry Pi over the container; docker and its compose are missing
	it('a board without docker', async () => {
		const missing = { exitCode: ProgramNotFound, stderr: 'bash: line 1: docker: command not found' };
		const transport = answerFacts(createFakeTransport(), {
			invokingUser: { stdout: fixture('invoking-user/deploy') },
			systemdDetectVirt: { exitCode: 1, stdout: fixture('systemd-detect-virt/none') },
			procDeviceTreeModel: { stdout: fixture('proc/device-tree-model.raspberry-pi') },
			dockerInfo: missing,
			dockerComposeVersion: missing,
			ipAddresses: { stdout: fixture('ip/addresses/raspberry-pi') },
			ipDefaultRoutes: { stdout: fixture('ip/default-routes/raspberry-pi') },
		});
		const snapshot = await snapshotSteps(async (ctx) => facts(ctx), { transport });

		await expect(snapshot.text).toMatchFileSnapshot('__snapshots__/facts.board-without-docker.snap.txt');
	});
});

//// programs

describe('programs', () => {
	it('all there', async () => {
		const snapshot = await snapshotSteps(async (ctx) => programs(ctx).require(['bash', 'sh'], { by: 'test' }));

		await expect(snapshot.text).toMatchFileSnapshot('__snapshots__/programs.all-there.snap.txt');
	});

	it('missing', async () => {
		const transport = createFakeTransport().on(matches(missingPrograms), { stdout: fixture('missing-programs/openssl') });
		const snapshot = await snapshotSteps(
			async (ctx) => programs(ctx).require(['openssl', 'curl'], { by: 'probe.certificate' }),
			{ transport },
		);

		await expect(snapshot.text).toMatchFileSnapshot('__snapshots__/programs.missing.snap.txt');
	});
});

//// reboot

const Fast = { interval: '1ms', timeout: '5ms' };

// the boot id answers in order: before the reboot, then every probe; the last one repeats
const bootIds = (...responses: readonly FakeResponse[]): ((script: string) => FakeResponse) => {
	let index = 0;

	return () => {
		const response = responses[Math.min(index, responses.length - 1)];

		index += 1;

		return response;
	};
};

// `marked`: the mark of `require` and its reasons; needrestart can't tell the kernel either way, as in a container
const host = (status: 'marked' | 'not-required', state: 'degraded' | 'running' = 'running'): FakeTransport => createFakeTransport()
	.on(matches(rebootRequiredFile), { stdout: fixture(`reboot/required-file/${status === 'marked' ? 'flag-only' : 'not-required'}`) })
	.on(matches(readFile, RebootReasonsPath), status === 'marked' ? { stdout: fixture('read-file/reboot-reasons') } : { exitCode: 2 })
	.on(matches(needrestartKernel), { stdout: fixture('needrestart/kernel.unknown') })
	.on('boot_id', bootIds(
		{ stdout: fixture('proc/boot-id.before-reboot') },
		{ exitCode: 255, stderr: 'ssh: connect to host test-host port 22: Connection refused' },
		{ stdout: fixture('proc/boot-id.after-reboot') },
	))
	.on('is-system-running', { exitCode: state === 'running' ? 0 : 1, stdout: fixture(`systemctl/system-running.${state}`) })
	.on(matches(systemctlFailed), { stdout: fixture('systemctl/failed.one-failed') });

describe('reboot', () => {
	it('ifRequired: not required', async () => {
		const snapshot = await snapshotSteps(async (ctx) => reboot(ctx).ifRequired(Fast), { transport: host('not-required') });

		await expect(snapshot.text).toMatchFileSnapshot('__snapshots__/reboot.not-required.snap.txt');
	});

	it('ifRequired: confirmed', async () => {
		const snapshot = await snapshotSteps(
			async (ctx) => reboot(ctx).ifRequired(Fast),
			{ transport: host('marked'), interaction: scriptedInteraction([{ kind: 'confirm', answer: true }]) },
		);

		await expect(snapshot.text).toMatchFileSnapshot('__snapshots__/reboot.confirmed.snap.txt');
	});

	it('ifRequired: declined', async () => {
		const snapshot = await snapshotSteps(
			async (ctx) => reboot(ctx).ifRequired(Fast),
			{ transport: host('marked'), interaction: scriptedInteraction([{ kind: 'confirm', answer: false }]) },
		);

		await expect(snapshot.text).toMatchFileSnapshot('__snapshots__/reboot.declined.snap.txt');
	});

	it('now: degraded after the reboot', async () => {
		const snapshot = await snapshotSteps(
			async (ctx) => reboot(ctx).now(Fast),
			{ transport: host('not-required', 'degraded'), interaction: nonInteractive({ yes: true }) },
		);

		await expect(snapshot.text).toMatchFileSnapshot('__snapshots__/reboot.degraded.snap.txt');
	});

	it('require: marks', async () => {
		const transport = createFakeTransport().on('test -e', { exitCode: 1 });
		const snapshot = await snapshotSteps(async (ctx) => reboot(ctx).require('eeprom'), { transport });

		await expect(snapshot.text).toMatchFileSnapshot('__snapshots__/reboot.require.snap.txt');
	});

	it('require: already marked', async () => {
		const snapshot = await snapshotSteps(async (ctx) => reboot(ctx).require('eeprom'));

		await expect(snapshot.text).toMatchFileSnapshot('__snapshots__/reboot.require-marked.snap.txt');
	});

	it('--check', async () => {
		const snapshot = await snapshotSteps(
			async (ctx) => {
				await reboot(ctx).require('config.txt');

				return reboot(ctx).ifRequired(Fast);
			},
			{ transport: host('not-required').on('test -e', { exitCode: 1 }), mode: { check: true } },
		);

		await expect(snapshot.text).toMatchFileSnapshot('__snapshots__/reboot.check.snap.txt');
	});
});

import { readFile, rebootRequiredFile } from 'taskop-shell';
import { describe, expect, it } from 'vitest';

import { createTestContext } from '../../runner/testing/context.fake.ts';
import { createLocalTransport, createRemoteCommand, InteractionRequiredError, nonInteractive } from '../../services/index.ts';
import { scriptedInteraction } from '../../services/interaction/interaction.fake.ts';
import { createFakeTransport } from '../../services/transport/transport.fake.ts';

import type { FakeResponse, FakeTransport } from '../../services/transport/transport.fake.ts';

import { RebootTimeoutError } from './reboot-errors.ts';
import { answerRebootStatus } from './reboot-status.fake.ts';
import type { RebootStatusAnswer } from './reboot-status.fake.ts';
import { rebootStatus } from './reboot-status.ts';
import { KernelReason, RebootReasonsPath } from './reboot.constants.ts';
import { reboot } from './reboot.ts';
import type { RebootStatus } from './reboot.types.ts';

const Fast = { interval: '1ms', timeout: '5ms' };

// the boot id answers in order: the read before the reboot, then every probe; the last one repeats
const bootIds = (...responses: readonly FakeResponse[]): ((script: string) => FakeResponse) => {
	let index = 0;

	return () => {
		const response = responses[Math.min(index, responses.length - 1)];

		index += 1;

		return response;
	};
};

const rebootingHost = (status: RebootStatusAnswer, ...probes: readonly FakeResponse[]): FakeTransport =>
	answerRebootStatus(
		createFakeTransport()
			.on('boot_id', bootIds({ stdout: 'old\n' }, ...probes))
			.on('is-system-running', { stdout: 'running\n' }),
		status,
	);

const statusOf = async (answer: RebootStatusAnswer): Promise<RebootStatus> => {
	const { ctx } = createTestContext({ kind: 'preflight', transport: answerRebootStatus(createFakeTransport(), answer) });

	return rebootStatus(ctx);
};

describe('rebootStatus', () => {
	it('nothing marked, no newer kernel', async () => {
		expect(await statusOf({})).toEqual({ required: false, reasons: [] });
	});

	it('the packages of the mark, the own reasons and the kernel, without repeats', async () => {
		expect(await statusOf({ packages: ['linux-image-arm64', 'libc6'], reasons: ['sshd config', 'libc6'], newerKernel: true }))
			.toEqual({ required: true, reasons: ['linux-image-arm64', 'libc6', 'sshd config', KernelReason] });
	});

	it('a newer kernel needs a reboot even without the mark', async () => {
		expect(await statusOf({ newerKernel: true })).toEqual({ required: true, reasons: [KernelReason] });
	});

	it('the mark without reasons: `require` without a reason', async () => {
		expect(await statusOf({ marked: true })).toEqual({ required: true, reasons: [] });
	});

	it('every command runs in strict bash of the login shell on this machine', async () => {
		const results = await Promise.all([rebootRequiredFile.build(), readFile.build(RebootReasonsPath)]
			.map(async (command) => createLocalTransport().exec(createRemoteCommand(command))));

		expect(results.map(({ exitCode }) => exitCode)).toEqual([0, 2]);
	});
});

// nothing to do, declined, degraded and require: `../primitives.snapshot.test.ts`
describe('reboot', () => {
	it('ifRequired: asks with the reasons, reboots, waits for a new boot id over separate connections and goes on', async () => {
		const transport = rebootingHost(
			{ reasons: ['config.txt: disable-wifi'] },
			{ exitCode: 255, stderr: 'Connection refused' },
			{ stdout: 'old\n' },
			{ stdout: 'new\n' },
		);
		const interaction = scriptedInteraction([{ kind: 'confirm', answer: true }]);
		const { ctx, events } = createTestContext({ transport, interaction, hostName: 'edge' });

		const result = await reboot(ctx).ifRequired(Fast);

		expect(result.status).toBe('changed');
		expect(interaction.requests[0].request.message)
			.toEqual({ code: 'core.ask.reboot', params: { hostName: 'edge', reasons: ['config.txt: disable-wifi'] } });

		const kinds = transport.calls.map((call) => (call.kind === 'exec' ? call.script.split(' ')[0] : call.kind));

		expect(kinds.slice(kinds.indexOf('systemd-run'))).toEqual(['systemd-run', 'disconnect', 'cat', 'cat', 'cat', 'systemctl']);

		const probes = transport.calls.filter((call) => call.kind === 'exec' && call.script.includes('boot_id'));

		expect(probes.map((call) => call.kind === 'exec' && call.multiplex)).toEqual([undefined, false, false, false]);
		expect(events.filter((event) => event.type.startsWith('host.reboot'))).toMatchObject([
			{ type: 'host.rebooting', hostName: 'edge', taskId: 'test:task', reasons: ['config.txt: disable-wifi'] },
			{ type: 'host.rebooted', hostName: 'edge', taskId: 'test:task' },
		]);
	});

	it('fails when the host doesn\'t come back in time', async () => {
		const transport = rebootingHost({}, { exitCode: 255 });
		const { ctx } = createTestContext({ transport, interaction: nonInteractive({ yes: true }) });

		await expect(reboot(ctx).now(Fast)).rejects.toBeInstanceOf(RebootTimeoutError);
		expect(transport.calls.filter((call) => call.kind === 'exec' && call.multiplex === false)).toHaveLength(5);
	});

	it('Ctrl+C stops waiting for the host', async () => {
		const controller = new AbortController();
		const transport = rebootingHost({}, { exitCode: 255 }).on('systemd-run', () => {
			controller.abort();

			return {};
		});
		const { ctx } = createTestContext({ transport, interaction: nonInteractive({ yes: true }), signal: controller.signal });

		await expect(reboot(ctx).now({ interval: '1ms', timeout: '1m' })).rejects.toMatchObject({ name: 'AbortError' });
		expect(transport.calls.some((call) => call.kind === 'exec' && call.multiplex === false)).toBe(false);
	});

	it('without a terminal and --yes the question is an error', async () => {
		const { ctx } = createTestContext({ transport: rebootingHost({ marked: true }) });

		await expect(reboot(ctx).ifRequired(Fast)).rejects.toBeInstanceOf(InteractionRequiredError);
	});

	it('rejects a multi-line reason', async () => {
		const { ctx } = createTestContext();

		await expect(reboot(ctx).require('a\nb')).rejects
			.toMatchObject({ code: 'core.reboot.multiline-reason', details: { reason: 'a\nb' } });
	});

	it('--check: require is remembered, ifRequired shows would-change without asking or rebooting', async () => {
		const transport = answerRebootStatus(createFakeTransport().on('test -e', { exitCode: 1 }));
		const fakeRun = createTestContext({ transport, mode: { check: true } });

		expect((await reboot(fakeRun.ctx).require('config.txt')).status).toBe('would-change');
		expect((await reboot(fakeRun.createContext('task', 'system:reboot')).ifRequired(Fast)).status).toBe('would-change');
		expect(transport.scripts().some((script) => script.startsWith('touch') || script.includes('systemd-run'))).toBe(false);
		expect(fakeRun.events.some((event) => event.type === 'interaction.requested')).toBe(false);
	});
});

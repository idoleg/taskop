import type { RunEvent, Task } from 'taskop-core';
import { answerRebootStatus, createFakeTransport, createTestContext, runTestTask } from 'taskop-core/testing';
import type { FakeTransport } from 'taskop-core/testing';
import {
	dpkgQueryInstalled,
	fileWrite,
	systemctl,
	ufwAllow,
	ufwDefaults,
	ufwEnable,
	ufwShowAdded,
	ufwStatus,
} from 'taskop-shell';
import { fixture, matches } from 'taskop-shell/testing';
import { describe, expect, it } from 'vitest';

import { SshdHardening } from './baseline.constants.ts';
import { restartSsh } from './restart-ssh.ts';
import { configuredServer, freshServer } from './server.fake.ts';
import { deployUserTask, firewallTask, identityTask, packagesTask, rebootTask, sshdTask } from './tasks.ts';

// fake data, the key of the config
const AuthorizedKeys = ['ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIFAKEFAKEFAKEFAKEFAKEFAKEFAKE you@example.com'];
const vars = { authorizedKeys: AuthorizedKeys };

const stepStatuses = (events: readonly RunEvent[]): string[] =>
	events.flatMap((event) => (event.type === 'step.finished' ? [event.status] : []));

const indexOfScript = (transport: FakeTransport, matcher: (script: string) => boolean): number =>
	transport.scripts().findIndex((script) => matcher(script));

// ufw installed, no rules yet, inactive
const serverWithUfw = (): FakeTransport => createFakeTransport()
	.on(matches(dpkgQueryInstalled), { stdout: 'ufw installed\n' })
	.on(matches(ufwShowAdded), { stdout: fixture('ufw/show-added/none') })
	.on(matches(ufwDefaults), { stdout: fixture('ufw/defaults.default') })
	.on(matches(ufwStatus), { stdout: fixture('ufw/status/inactive') });

describe('firewall', () => {
	it('allows ssh before it enables ufw', async () => {
		const transport = serverWithUfw();

		await runTestTask(firewallTask, { transport });

		const allowSsh = indexOfScript(transport, matches(ufwAllow, ['22/tcp']));

		expect(allowSsh).toBeGreaterThan(-1);
		expect(allowSsh).toBeLessThan(indexOfScript(transport, matches(ufwEnable)));
	});

	it('allows the port sshd listens on when it isn\'t 22', async () => {
		const transport = serverWithUfw();

		await runTestTask(firewallTask, { transport, connection: { port: 2222 } });

		expect(indexOfScript(transport, matches(ufwAllow, ['2222/tcp']))).toBeGreaterThan(-1);
		expect(indexOfScript(transport, matches(ufwAllow, ['22/tcp']))).toBe(-1);
	});

	it('in check mode on a fresh server, warns and skips the firewall', async () => {
		const transport = freshServer();
		const { events } = await runTestTask(firewallTask, { transport, mode: { check: true } });
		const ufwMatchers = [matches(ufwShowAdded), matches(ufwStatus), matches(ufwAllow), matches(ufwEnable)];

		expect(transport.scripts().filter((script) => ufwMatchers.some((matcher) => matcher(script)))).toEqual([]);
		expect(events).toContainEqual(expect.objectContaining({ type: 'log', level: 'warn' }));
	});
});

describe('sshd', () => {
	it('checks the drop-in on its own, then the whole config, and defers the restart', async () => {
		const transport = freshServer();
		const { deferredRequests } = await runTestTask(sshdTask, { transport });
		const written = transport.calls.flatMap((call) => (call.kind === 'exec' && matches(fileWrite)(call.script) ? [call.input] : []));
		const checkDropIn = transport.scripts().findIndex((script) => /^sshd -t -f \S*00-baseline\.conf\.taskop-/.test(script));

		expect(written).toEqual([SshdHardening]);
		expect(checkDropIn).toBeGreaterThan(-1);
		expect(transport.scripts().lastIndexOf('sshd -t')).toBeGreaterThan(checkDropIn);
		expect(deferredRequests()).toMatchObject([{ action: { name: 'restart-ssh' } }]);
	});

	it('fails the host at once when the whole config is broken', async () => {
		const transport = freshServer().on(/^sshd -t$/, { exitCode: 255, stderr: 'Bad configuration option: PermitRootLogn' });

		await expect(runTestTask(sshdTask, { transport })).rejects.toThrow();
	});

	it('leaves a drop-in that is already right: no restart', async () => {
		const { deferredRequests } = await runTestTask(sshdTask, { transport: configuredServer(AuthorizedKeys) });

		expect(deferredRequests()).toEqual([]);
	});
});

describe('restart-ssh', () => {
	it('restarts only after sshd -t accepted the config', async () => {
		const transport = createFakeTransport();
		const { ctx } = createTestContext({ kind: 'deferred', transport });

		await restartSsh.run(ctx, []);

		expect(transport.scripts()).toEqual(['sshd -t', expect.stringMatching(/systemctl restart ssh/)]);
	});

	it('keeps the running sshd when the config is broken', async () => {
		const transport = createFakeTransport().on('sshd -t', { exitCode: 255, stderr: 'Bad configuration option: PermitRootLogn' });
		const { ctx } = createTestContext({ kind: 'deferred', transport });

		await expect(restartSsh.run(ctx, [])).rejects.toThrow();
		expect(transport.scripts().some((script) => matches(systemctl)(script))).toBe(false);
	});
});

describe('deploy-user', () => {
	it('checks the sudoers file with visudo before it is put in place', async () => {
		const transport = freshServer();

		await runTestTask(deployUserTask, { transport, vars });

		expect(transport.scripts().some((script) => /^visudo -cf \S*\.deploy\.taskop-/.test(script))).toBe(true);
	});
});

describe('identity', () => {
	it('points 127.0.1.1 at the new name', async () => {
		const transport = freshServer();

		await runTestTask(identityTask, { transport, hostName: 'web1' });

		const written = transport.calls.flatMap((call) => (call.kind === 'exec' && matches(fileWrite)(call.script) ? [call.input] : []));

		expect(written).toEqual(['127.0.0.1\tlocalhost\n127.0.1.1\tweb1\n']);
	});
});

describe('reboot', () => {
	it('would reboot when the upgrade asks for it', async () => {
		const transport = answerRebootStatus(createFakeTransport(), { packages: ['linux-image-amd64'] });
		const { events } = await runTestTask(rebootTask, { transport, mode: { check: true } });

		expect(stepStatuses(events)).toContain('would-change');
	});
});

describe('a second run', () => {
	const tasks: readonly Task[] = [packagesTask, identityTask, deployUserTask, firewallTask, sshdTask, rebootTask];

	it.each(tasks.map((task) => [task.name, task] as const))('%s is all ok on a configured server', async (_, task) => {
		const transport = configuredServer(AuthorizedKeys);
		const { events, deferredRequests } = await runTestTask(task, { transport, vars, hostName: 'web1' });

		expect(stepStatuses(events).filter((status) => status !== 'ok')).toEqual([]);
		expect(deferredRequests()).toEqual([]);
	});
});

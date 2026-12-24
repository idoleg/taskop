import { connection } from 'taskop-core';
import { createFakeTransport, createTestContext } from 'taskop-core/testing';
import { describe, expect, it } from 'vitest';

import { ufw } from '../ufw.operation.ts';

// The plain states: `rules.snapshot.test.ts`. Here — the order and what is never deleted.

const AddedRules = [
	'Added user rules (see \'ufw status\' for running firewall):',
	'ufw allow 2222/tcp',
	'ufw allow 80',
	'ufw allow from 192.168.1.0/24 to any port 5432 proto tcp',
	'',
].join('\n');

// the port `createTestContext` connects to
const ConnectionPort = 22;

describe('ufw.rules', () => {
	it('adds before it deletes, then sets the defaults', async () => {
		const transport = createFakeTransport()
			.on('show added', { stdout: AddedRules })
			.on('DEFAULT_', { stdout: 'DEFAULT_INPUT_POLICY="ACCEPT"\nDEFAULT_OUTPUT_POLICY="ACCEPT"\n' });
		const { ctx } = createTestContext({ transport });

		const result = await ufw(ctx).rules({
			rules: [{ port: 2222, proto: 'tcp' }, { port: 443, proto: 'tcp' }],
			defaults: { incoming: 'deny', outgoing: 'allow' },
		});

		expect(result).toMatchObject({ status: 'changed', changed: true });
		expect(transport.scripts().filter((script) => !script.includes('show added') && !script.includes('DEFAULT_'))).toEqual([
			'ufw allow 443/tcp',
			'ufw delete allow 80',
			'ufw delete allow from 192.168.1.0/24 to any port 5432 proto tcp',
			'ufw default deny incoming',
		]);
	});

	it('never deletes the rule of the connection port; unmanaged rules stay, with warnings', async () => {
		const transport = createFakeTransport().on('show added', { stdout: `ufw allow ${ConnectionPort}/tcp\nufw limit 2200/tcp\n` });
		const { ctx, events } = createTestContext({ transport });

		expect(await ufw(ctx).rules({ rules: [{ port: 2222, proto: 'tcp' }] })).toMatchObject({ status: 'changed' });
		expect(transport.scripts().some((script) => script.startsWith('ufw delete'))).toBe(false);

		const warnings = events.flatMap((event) => (event.type === 'log' && event.level === 'warn' ? [event.message] : []));

		expect(warnings).toEqual([
			{ code: 'operations.ufw.unmanaged-rule', params: { line: 'ufw limit 2200/tcp' } },
			{ code: 'operations.ufw.protected-rule', params: { port: ConnectionPort, rule: `ufw allow ${ConnectionPort}/tcp` } },
		]);
	});

	it('protects the bootstrap connection port until switching to the regular connection', async () => {
		const addedRules = 'ufw allow 22/tcp\nufw allow 2222/tcp\n';
		const bootstrap = createFakeTransport().on('show added', { stdout: addedRules });
		const regular = createFakeTransport().on('show added', { stdout: addedRules });
		const { ctx, events } = createTestContext({ transport: bootstrap, regularTransport: regular, connection: { port: 2222 } });

		await ufw(ctx).rules({ rules: [{ port: 2222, proto: 'tcp' }] });

		expect(bootstrap.scripts().some((script) => script.startsWith('ufw delete'))).toBe(false);
		expect(events).toContainEqual(expect.objectContaining({
			type: 'log',
			level: 'warn',
			message: { code: 'operations.ufw.protected-rule', params: { port: 22, rule: 'ufw allow 22/tcp' } },
		}));

		await connection(ctx).useRegular({ interval: '1ms', timeout: '1m' });
		await ufw(ctx).rules({ rules: [{ port: 2222, proto: 'tcp' }] });

		expect(regular.scripts()).toContain('ufw delete allow 22/tcp');
	});

	it('--check --diff: deletions are would-change steps with a patch, nothing is run', async () => {
		const transport = createFakeTransport().on('show added', { stdout: AddedRules });
		const { ctx, events } = createTestContext({ transport, mode: { check: true, diff: true } });

		expect(await ufw(ctx).rules({ rules: [{ port: 2222, proto: 'tcp' }, { port: 80 }] })).toMatchObject({ status: 'would-change' });
		expect(transport.scripts()).toEqual(['ufw show added']);

		// read-only commands are `ok` steps of their own
		const finished = events.flatMap((event) => (event.type === 'step.finished' && event.status !== 'ok' ? [event] : []));

		expect(finished).toHaveLength(1);
		expect(finished[0]).toMatchObject({
			name: 'ufw delete allow from 192.168.1.0/24 to any port 5432 proto tcp',
			status: 'would-change',
			diff: { hunks: [expect.objectContaining({ lines: ['-ufw allow from 192.168.1.0/24 to any port 5432 proto tcp'] })] },
		});
	});
});

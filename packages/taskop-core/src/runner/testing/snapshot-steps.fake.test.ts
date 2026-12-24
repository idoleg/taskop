import { tmpdir } from 'node:os';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { defineDeferredAction } from '../../config/index.ts';
import { ask, defer, ensure, log, maskSecret, remote } from '../../primitives/index.ts';
import { scriptedInteraction } from '../../services/interaction/interaction.fake.ts';
import { createFakeTransport } from '../../services/transport/transport.fake.ts';

import { snapshotSteps } from './snapshot-steps.fake.ts';

describe('snapshotSteps', () => {
	it('steps, their commands with stdin and statuses, the result: `remote` is one entry with the status of its step', async () => {
		const transport = createFakeTransport().on('test -e', { exitCode: 1 });
		const snapshot = await snapshotSteps(
			async (ctx) => ensure(ctx, {
				name: 'config /etc/app.conf',
				check: async () => (await remote(ctx, { readOnly: true, nothrow: true })`test -e /etc/app.conf`).exitCode === 0,
				apply: async () => {
					await remote(ctx, { input: 'a=1\n\nb=2' })`cat > /etc/app.conf`;
				},
			}),
			{ transport, connection: { user: 'deploy', become: true } },
		);

		expect(snapshot.text).toBe([
			'# test-host: deploy@test-host:22, become: yes',
			'',
			'▸ config /etc/app.conf',
			'  $ test -e /etc/app.conf  [read]',
			'    → exit 1, ok',
			'  $ cat > /etc/app.conf',
			'    | a=1',
			'    |',
			'    | b=2',
			'    \\ No newline at end of file',
			'    → changed',
			'  = changed',
			'',
			'result: {',
			'  "status": "changed",',
			'  "changed": true',
			'}',
			'total: changed',
			'',
		].join('\n'));
		expect(snapshot.changedSteps).toEqual(['cat > /etc/app.conf = changed', 'config /etc/app.conf = changed']);
	});

	it('a secret is masked in commands, stdin, the result, payloads and errors', async () => {
		const restart = defineDeferredAction<{ readonly token: string }>({ name: 'restart', run: async () => {} });
		const snapshot = await snapshotSteps(async (ctx) => {
			const token = maskSecret(ctx, 'fake-token-value');

			await remote(ctx, { input: `TOKEN=${token}\n` })`cat > /etc/app.env`;
			defer(ctx, restart, { token });

			throw new Error(`failed with ${token}`);
		});

		expect(snapshot.text).not.toContain('fake-token-value');
		expect(snapshot.text).toContain('| TOKEN=***');
		expect(snapshot.text).toContain('deferred: restart [\n  {\n    "token": "***"\n  }\n]');
		expect(snapshot.text).toContain('total: failed: failed with ***');
	});

	it('temporary names, times, the root and temporary directories are the same on every run and machine', async () => {
		const rootDirectory = path.join(tmpdir(), 'taskop-snapshot-root');
		const snapshot = await snapshotSteps(async (ctx) => {
			await remote(ctx)`mv /etc/.app.conf.taskop-1a2b3c4d /etc/app.conf && cp /etc/app.conf /etc/app.conf.20261104-103303.bak`;
			await remote(ctx, { input: '{"appliedAt":"2026-11-04T10:36:56.384Z"}\n' })`cat > ${`${rootDirectory}/local/x`}`;
			await remote(ctx)`rm -rf ${path.join(tmpdir(), 'taskop-inject-Ab12Cd')}/template ${'/srv/backup.tar.gz.0f1e2d3c.part'}`;
		}, { rootDirectory });

		expect(snapshot.text).toContain('mv /etc/.app.conf.taskop-XXXX /etc/app.conf && cp /etc/app.conf /etc/app.conf.<time>.bak');
		expect(snapshot.text).toContain('{"appliedAt":"<time>"}');
		expect(snapshot.text).toContain('cat > <root>/local/x');
		expect(snapshot.text).toContain('rm -rf <tmp>/template /srv/backup.tar.gz.XXXX.part');
	});

	it('binary stdin is its size and hash', async () => {
		const snapshot = await snapshotSteps(async (ctx) => remote(ctx, { input: Buffer.from([0, 1, 2]) })`cat > /etc/app.bin`);

		expect(snapshot.text).toContain('| <binary, 3 bytes, sha256 ae4b3280e56e2faf83f414a6e3dabe9d5fbe18976544c05fed121accb85b53fc>');
	});

	it('questions with their answers, a password masked; warnings; local commands are tagged', async () => {
		const snapshot = await snapshotSteps(
			async (ctx) => {
				await ask(ctx).confirm({ message: 'Continue?', reason: 'test' });
				await ask(ctx).password({ message: 'Password', reason: 'test' });
				log(ctx).warn('careful');
				log(ctx).info('left out');
			},
			{
				interaction: scriptedInteraction([{ kind: 'confirm', answer: true }, { kind: 'password', answer: 'fake-password' }]),
			},
		);

		expect(snapshot.text).toContain('? confirm: Continue? → true\n? password: Password → ***\n! careful\n');
		expect(snapshot.text).not.toContain('left out');
		expect(snapshot.text).not.toContain('fake-password');
	});
});

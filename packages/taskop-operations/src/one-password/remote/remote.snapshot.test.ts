import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { remote } from 'taskop-core';
import { createFakeTransport, snapshotSteps } from 'taskop-core/testing';
import { rawShell } from 'taskop-shell';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createOnePassword } from '../one-password.operation.ts';

// what `opInject` prints when it moved the rendered file into place
const InjectChangedMarker = 'taskop:inject-changed';

import type { RemoteOnePassword } from './remote.types.ts';

describe('createOnePassword, remote mode', () => {
	let directory = '';
	const connectSecrets = (): RemoteOnePassword => createOnePassword({
		name: 'server-op',
		mode: 'remote',
		connect: (host) => ({ url: `http://${String(host.vars.connectHost)}:8080`, tokenFile: '/etc/taskop/op-connect-token' }),
	});
	// the templates are read by path when declared: no `rootDirectory` needed
	const onWeb = { hostName: 'web1', vars: { connectHost: '10.0.0.2' } };

	beforeAll(() => {
		directory = mkdtempSync(path.join(os.tmpdir(), 'one-password-snapshot-'));
		writeFileSync(
			path.join(directory, 'database.env.tpl'),
			'DB_USER={{ op://Server/Db/user }}\nDB_PASSWORD={{ op://Server/Db/password }}\n',
		);
		writeFileSync(path.join(directory, 'worker.env'), 'API_ID=op://Server/.env.worker/API_ID\n');
	});

	afterAll(() => {
		rmSync(directory, { recursive: true, force: true });
	});

	it('a key in env', async () => {
		const secrets = connectSecrets();
		const databaseUrl = secrets.key('op://Server/.env.app/DATABASE_URL');
		const snapshot = await snapshotSteps(
			async (ctx) => remote(ctx, { env: { DATABASE_URL: databaseUrl } })`docker compose up -d app`,
			onWeb,
		);

		await expect(snapshot.text).toMatchFileSnapshot('__snapshots__/remote.env.snap.txt');
	});

	it('inject: changed', async () => {
		const secrets = connectSecrets();
		const template = secrets.template(path.join(directory, 'database.env.tpl'));
		const transport = createFakeTransport().on('op inject', { stdout: `${InjectChangedMarker}\n` });
		const snapshot = await snapshotSteps(
			async (ctx) => secrets(ctx).inject(template, { output: '/srv/app/secrets/database.env', mode: '0600', owner: 'deploy' }),
			{ ...onWeb, transport },
		);

		await expect(snapshot.text).toMatchFileSnapshot('__snapshots__/remote.inject-changed.snap.txt');
	});

	it('inject: the same', async () => {
		const secrets = connectSecrets();
		const template = secrets.template(path.join(directory, 'database.env.tpl'));
		const snapshot = await snapshotSteps(
			async (ctx) => secrets(ctx).inject(template, { output: '/srv/app/secrets/database.env' }),
			onWeb,
		);

		await expect(snapshot.text).toMatchFileSnapshot('__snapshots__/remote.inject-same.snap.txt');
	});

	it('inject: --check', async () => {
		const secrets = connectSecrets();
		const template = secrets.template(path.join(directory, 'database.env.tpl'));
		const snapshot = await snapshotSteps(
			async (ctx) => secrets(ctx).inject(template, { output: '/srv/app/secrets/database.env' }),
			{ ...onWeb, mode: { check: true } },
		);

		await expect(snapshot.text).toMatchFileSnapshot('__snapshots__/remote.inject-check.snap.txt');
	});

	it('run', async () => {
		const secrets = connectSecrets();
		const envFile = secrets.template(path.join(directory, 'worker.env'));
		const snapshot = await snapshotSteps(
			async (ctx) => secrets(ctx).run({ envFile, command: rawShell`docker compose run --rm worker`, readOnly: true }),
			onWeb,
		);

		await expect(snapshot.text).toMatchFileSnapshot('__snapshots__/remote.run.snap.txt');
	});

	it('preflight: a key that does not read', async () => {
		const secrets = connectSecrets();

		secrets.key('op://Server/Db/url');
		secrets.key('op://Server/Gone/key');

		const transport = createFakeTransport().on('for reference', { stdout: 'op://Server/Gone/key\n' });
		const snapshot = await snapshotSteps(async (ctx) => secrets.host?.(ctx, {}), { ...onWeb, kind: 'preflight', transport });

		await expect(snapshot.text).toMatchFileSnapshot('__snapshots__/remote.preflight-missing.snap.txt');
	});
});

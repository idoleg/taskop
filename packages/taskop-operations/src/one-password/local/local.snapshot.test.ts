import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { createFakeTransport, snapshotSteps } from 'taskop-core/testing';
import type { FakeTransport } from 'taskop-core/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createOnePassword } from '../one-password.operation.ts';

const Vault: Readonly<Record<string, string>> = {
	'op://Server/Db/user': 'app-user',
	'op://Server/Db/password': 'fake-db-password',
};

// the fake `op` of the laptop: `op read` from the vault above, no `op inject`, so reads go one by one
const localOp = (): FakeTransport => createFakeTransport().on('op read', (script) => {
	const reference = Object.keys(Vault).find((key) => script.includes(key));

	return reference ? { stdout: Vault[reference] } : { exitCode: 1, stderr: '[ERROR] could not find item' };
});

describe('createOnePassword, local mode', () => {
	let directory = '';

	beforeAll(() => {
		directory = mkdtempSync(path.join(os.tmpdir(), 'one-password-snapshot-'));
		writeFileSync(
			path.join(directory, 'database.env.tpl'),
			'DB_USER={{ op://Server/Db/user }}\nDB_PASSWORD={{ op://Server/Db/password }}\n',
		);
	});

	afterAll(() => {
		rmSync(directory, { recursive: true, force: true });
	});

	it('render', async () => {
		const secrets = createOnePassword({ name: 'client-op', mode: 'local' });
		const template = secrets.template(path.join(directory, 'database.env.tpl'));
		const snapshot = await snapshotSteps(async (ctx) => secrets(ctx).render(template), { localTransport: localOp() });

		await expect(snapshot.text).toMatchFileSnapshot('__snapshots__/local.render.snap.txt');
	});

	it('preflight: a missing key', async () => {
		const secrets = createOnePassword({ name: 'client-op', mode: 'local' });

		secrets.key('op://Server/Db/user');
		secrets.key('op://Server/Gone/key');

		const snapshot = await snapshotSteps(async (ctx) => secrets.run?.(ctx), { kind: 'run', localTransport: localOp() });

		await expect(snapshot.text).toMatchFileSnapshot('__snapshots__/local.preflight-missing.snap.txt');
	});
});

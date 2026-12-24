import { createFakeTransport, snapshotSteps } from 'taskop-core/testing';
import type { FakeTransport } from 'taskop-core/testing';
import { directoryState, fileState, useradd, userState } from 'taskop-shell';
import { fixture, matches } from 'taskop-shell/testing';
import { describe, expect, it } from 'vitest';

import { directoryStateOutput, fileStateOutput } from '../../file/file-state.fake.ts';

import { user } from '../user.operation.ts';

// fixed keys: a key generated per run would change the snapshot every time
// fake key
const CiPublicKey = 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIMjNjezDCTIS0ep1qJvVykdEvxN+hxByCEYsNbq0H2A5';
const CiKey = `restrict,command="/usr/local/bin/ci-deploy" ${CiPublicKey} ci`;
// fake key
const OldKey = 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAICvKub1cIuuhT2qEuauyZqnLCJWxUSfDurpj32i7dRsX old';
const KeysPath = '/home/deploy/.ssh/authorized_keys';

// `user/existing`: deploy with the groups sudo and docker, /bin/bash
const existingUser = (keys?: string): FakeTransport => createFakeTransport()
	.on(matches(userState), { stdout: fixture('user/state/existing') })
	.on(matches(directoryState, '/home/deploy/.ssh'), { stdout: directoryStateOutput('700 deploy deploy') })
	.on(matches(fileState, KeysPath), keys === undefined ? {} : { stdout: fileStateOutput(keys, '600 deploy deploy') });

describe('user.ensure', () => {
	const options = { name: 'deploy', groups: ['sudo', 'docker'], shell: '/bin/bash', authorizedKeys: [CiKey] };

	it('missing', async () => {
		let created = false;
		const transport = createFakeTransport()
			.on(matches(userState), () => ({ stdout: created ? fixture('user/state/existing') : fixture('user/state/missing') }))
			.on(matches(useradd), () => {
				created = true;

				return {};
			});
		const snapshot = await snapshotSteps(async (ctx) => user(ctx).ensure(options), { transport });

		await expect(snapshot.text).toMatchFileSnapshot('__snapshots__/ensure.missing.snap.txt');
	});

	it('matches', async () => {
		const snapshot = await snapshotSteps(async (ctx) => user(ctx).ensure(options), { transport: existingUser(`${CiKey}\n`) });

		await expect(snapshot.text).toMatchFileSnapshot('__snapshots__/ensure.matches.snap.txt');
	});

	it('groups, shell and keys differ', async () => {
		const snapshot = await snapshotSteps(
			async (ctx) => user(ctx).ensure({ ...options, groups: ['docker'], shell: '/bin/sh' }),
			{ transport: existingUser(`${CiKey}\n${OldKey}\n`) },
		);

		await expect(snapshot.text).toMatchFileSnapshot('__snapshots__/ensure.differs.snap.txt');
	});

	it('--check', async () => {
		const transport = createFakeTransport().on(matches(userState), { stdout: fixture('user/state/missing') });
		const snapshot = await snapshotSteps(async (ctx) => user(ctx).ensure(options), { transport, mode: { check: true } });

		await expect(snapshot.text).toMatchFileSnapshot('__snapshots__/ensure.check.snap.txt');
	});
});

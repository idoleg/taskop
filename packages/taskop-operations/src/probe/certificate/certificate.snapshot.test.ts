import { createFakeTransport, snapshotSteps } from 'taskop-core/testing';
import { missingPrograms, opensslCertificate } from 'taskop-shell';
import { fixture, matches } from 'taskop-shell/testing';
import { describe, expect, it } from 'vitest';

import { probedHost } from '../probe-state.fake.ts';
import { probe } from '../probe.operation.ts';

describe('probe.certificate', () => {
	it('valid', async () => {
		const snapshot = await snapshotSteps(
			async (ctx) => probe(ctx).certificate({ port: 443, serverName: 'example.com' }),
			{ transport: probedHost() },
		);

		await expect(snapshot.text).toMatchFileSnapshot('__snapshots__/certificate.valid.snap.txt');
	});

	it('no listener', async () => {
		const transport = createFakeTransport().on(matches(opensslCertificate), { stdout: fixture('openssl/certificate.no-listener') });
		const snapshot = await snapshotSteps(async (ctx) => probe(ctx).certificate({ port: 443 }), { transport });

		await expect(snapshot.text).toMatchFileSnapshot('__snapshots__/certificate.no-listener.snap.txt');
	});

	it('no openssl', async () => {
		const transport = createFakeTransport().on(matches(missingPrograms), { stdout: fixture('missing-programs/openssl') });
		const snapshot = await snapshotSteps(async (ctx) => probe(ctx).certificate({ port: 443 }), { transport });

		await expect(snapshot.text).toMatchFileSnapshot('__snapshots__/certificate.no-openssl.snap.txt');
	});
});

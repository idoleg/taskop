import { generateKeyPairSync } from 'node:crypto';

import { createFakeTransport, createTestContext } from 'taskop-core/testing';
import type { FakeTransport } from 'taskop-core/testing';
import { directoryState, fileState, userState } from 'taskop-shell';
import { matches } from 'taskop-shell/testing';
import { describe, expect, it } from 'vitest';

import { directoryStateOutput, fileStateOutput } from '../../file/file-state.fake.ts';

import type { AuthorizedKeyProblem } from '../../shared/index.ts';
import { user } from '../user.operation.ts';

import { assertAuthorizedKeys, renderAuthorizedKeys, sameGroups } from './ensure.utils.ts';

// `ssh-ed25519 <blob>`: the blob is the length-prefixed type, then the length-prefixed 32 bytes of the public key
const ed25519PublicKey = (): string => {
	const { publicKey } = generateKeyPairSync('ed25519');
	const field = (bytes: Buffer): Buffer => Buffer.concat([Buffer.from([0, 0, 0, bytes.length]), bytes]);
	// the raw key is the last 32 bytes of the SPKI encoding
	const blob = Buffer.concat([field(Buffer.from('ssh-ed25519')), field(publicKey.export({ type: 'spki', format: 'der' }).subarray(-32))]);

	return `ssh-ed25519 ${blob.toString('base64')}`;
};

const rsaPublicKey = (): string => {
	const { publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
	const { n: modulus = '', e: exponent = '' } = publicKey.export({ format: 'jwk' });
	const field = (bytes: Buffer): Buffer => {
		const length = Buffer.alloc(4);

		length.writeUInt32BE(bytes.length);

		return Buffer.concat([length, bytes]);
	};
	// mpint: a leading zero byte keeps a modulus with the high bit set positive
	const mpint = (base64Url: string): Buffer => {
		const bytes = Buffer.from(base64Url, 'base64url');

		return field(bytes[0] >= 0x80 ? Buffer.concat([Buffer.from([0]), bytes]) : bytes);
	};
	const blob = Buffer.concat([field(Buffer.from('ssh-rsa')), mpint(exponent), mpint(modulus)]);

	return `ssh-rsa ${blob.toString('base64')}`;
};

const KeysPath = '/home/deploy/.ssh/authorized_keys';
const CiKey = `restrict,command="/usr/local/bin/ci-deploy" ${ed25519PublicKey()} ci`;
const OldKey = `${ed25519PublicKey()} old`;

// `file.content` writes the temporary file through stdin
const writtenKeys = (transport: FakeTransport): string | undefined =>
	transport.calls
		.flatMap((call) => (call.kind === 'exec' && call.script.startsWith('cat > /home/deploy/.ssh/.authorized_keys') ? [call.input] : []))
		.at(-1);

// a host where `deploy` exists: `authorized_keys` is whatever was written last
const existingUserHost = (groups: string, initialKeys?: string): FakeTransport => {
	const transport = createFakeTransport()
		.on(matches(userState), { stdout: `passwd=deploy:x:1001:1001::/home/deploy:/bin/bash\ngroup=deploy\ngroups=${groups}\n` })
		.on(matches(directoryState, '/home/deploy/.ssh'), { stdout: directoryStateOutput('700 deploy deploy') });

	return transport.on(matches(fileState, KeysPath), () => {
		const content = writtenKeys(transport) ?? initialKeys;

		return content === undefined ? {} : { stdout: fileStateOutput(content, '600 deploy deploy') };
	});
};

describe('user utils', () => {
	it('groups compare as sets; keys one per line', () => {
		expect(sameGroups(['adm', 'docker'], ['docker', 'adm'])).toBe(true);
		expect(sameGroups(['adm'], ['adm', 'docker'])).toBe(false);
		expect(renderAuthorizedKeys([`${CiKey} `, OldKey])).toBe(`${CiKey}\n${OldKey}\n`);
		expect(renderAuthorizedKeys([])).toBe('');
	});
});

const thrownBy = (call: () => void): Error | undefined => {
	try {
		call();

		return undefined;
	} catch (caught) {
		return caught as Error;
	}
};

describe('authorized keys check', () => {
	it.each([
		['ed25519 with a comment', `${ed25519PublicKey()} me@laptop`],
		['ed25519 without a comment', ed25519PublicKey()],
		['rsa', `${rsaPublicKey()} me@laptop`],
		['options with quoted spaces', `restrict,command="/usr/bin/run a b",from="10.0.0.1" ${ed25519PublicKey()} ci`],
		['a comment with spaces', `${ed25519PublicKey()} CI deploy key`],
	])('accepts %s', (_, key) => {
		expect(() => assertAuthorizedKeys([key])).not.toThrow();
	});

	it.each<[string, string, AuthorizedKeyProblem['code']]>([
		[
			'a private key',
			'-----BEGIN OPENSSH PRIVATE KEY----- b3BlbnNzaC1rZXk -----END OPENSSH PRIVATE KEY-----',
			'operations.user.key-private',
		],
		['a multi-line paste', `${ed25519PublicKey()}\nmore`, 'operations.user.key-multiline'],
		['an unknown type', 'ssh-foo AAAAC3NzaC1lZDI1NTE5', 'operations.user.key-not-a-line'],
		['plain text', 'just some text', 'operations.user.key-not-a-line'],
		['a key cut off when copied', ed25519PublicKey().slice(0, 30), 'operations.user.key-broken'],
		['a blob of another type', ed25519PublicKey().replace('ssh-ed25519', 'ssh-rsa'), 'operations.user.key-broken'],
		['the type without the blob', 'ssh-ed25519', 'operations.user.key-broken'],
	])('rejects %s, naming the position but not the line', (_, key, code) => {
		const error = thrownBy(() => assertAuthorizedKeys([ed25519PublicKey(), key]));

		expect(error).toMatchObject({ code: 'operations.user.invalid-keys', details: { problems: [{ code, params: { position: 2 } }] } });
		// the type of the key may be named, the blob or the text of the line may not
		key
			.split(/\s+/)
			.filter((token) => token.length > 20)
			.forEach((token) => expect(JSON.stringify(error)).not.toContain(token));
	});

	it('the operation checks the keys before any command', async () => {
		const transport = createFakeTransport();
		const { ctx } = createTestContext({ transport });

		await expect(user(ctx).ensure({ name: 'deploy', authorizedKeys: ['-----BEGIN OPENSSH PRIVATE KEY-----'] }))
			.rejects.toMatchObject({ details: { problems: [{ code: 'operations.user.key-private', params: { position: 1 } }] } });
		expect(transport.calls).toEqual([]);
	});
});

// a missing user, --check and the commands of a change: `user.snapshot.test.ts`
describe('user', () => {
	it('a repeated run is ok; a key left out of the list is removed from authorized_keys', async () => {
		const transport = existingUserHost('deploy docker', `${CiKey}\n${OldKey}\n`);
		const { ctx } = createTestContext({ transport });

		expect(await user(ctx).ensure({ name: 'deploy', groups: ['docker'], shell: '/bin/bash', authorizedKeys: [CiKey] }))
			.toMatchObject({ status: 'changed' });
		expect(writtenKeys(transport)).toBe(`${CiKey}\n`);

		const { ctx: againCtx } = createTestContext({ transport });

		expect(await user(againCtx).ensure({ name: 'deploy', groups: ['docker'], shell: '/bin/bash', authorizedKeys: [CiKey] }))
			.toMatchObject({ status: 'ok' });
	});

	it('brings the supplementary groups to exactly the list and changes the shell', async () => {
		const transport = existingUserHost('deploy docker adm');
		const { ctx } = createTestContext({ transport });

		expect(await user(ctx).ensure({ name: 'deploy', groups: ['docker'], shell: '/bin/sh' })).toMatchObject({ status: 'changed' });
		// without authorizedKeys the file is not touched
		expect(writtenKeys(transport)).toBeUndefined();
	});

	it('rejects a name useradd would not take', async () => {
		const { ctx } = createTestContext({ transport: createFakeTransport() });

		await expect(user(ctx).ensure({ name: 'Deploy User' }))
			.rejects.toMatchObject({ code: 'operations.user.invalid-name', details: { name: 'Deploy User' } });
	});
});

import { createFakeTransport, runTestTask, scriptedInteraction } from 'taskop-core/testing';
import type { FakeTransport } from 'taskop-core/testing';
import { fileWrite, pathExists } from 'taskop-shell';
import { matches } from 'taskop-shell/testing';
import { describe, expect, it } from 'vitest';

import { basicAuthTask } from './basic-auth.ts';

const Password = 'correct-horse-battery';
// real output of `openssl passwd -apr1 -stdin` for this password
const Hash = '$apr1$jGlzCZTZ$10t9hJQPPHD0BZqKbSo8l0';

// `test -e` exits with 1 for a missing path
const hostWithoutFile = (): FakeTransport =>
	createFakeTransport().on(matches(pathExists), { exitCode: 1 });

const hostWithFile = (): FakeTransport =>
	createFakeTransport().on(matches(pathExists), { exitCode: 0 });

const machineWithOpenssl = (): FakeTransport =>
	createFakeTransport().on('openssl passwd', { stdout: `${Hash}\n` });

const writtenContents = (transport: FakeTransport): (string | undefined)[] =>
	transport.calls.flatMap((call) => (call.kind === 'exec' && matches(fileWrite)(call.script) ? [call.input] : []));

describe('basic-auth', () => {
	it('hashes the password locally and writes only the hash, masked in the events and the diff', async () => {
		const transport = hostWithoutFile();
		const localTransport = machineWithOpenssl();
		const interaction = scriptedInteraction([{ kind: 'password', answer: Password }]);
		const mode = { diff: true };
		const { events } = await runTestTask(basicAuthTask, { transport, localTransport, interaction, mode, hostName: 'web1' });

		// the password reaches openssl through stdin, never in the command line
		expect(localTransport.calls).toMatchObject([{ kind: 'exec', input: `${Password}\n` }]);
		expect(localTransport.scripts().join('\n')).not.toContain(Password);
		expect(writtenContents(transport)).toEqual([`admin:${Hash}\n`]);

		const serialized = JSON.stringify(events);

		expect(serialized).not.toContain(Password);
		expect(serialized).not.toContain(Hash);
		expect(serialized).toContain('+admin:***');
	});

	it('leaves an existing file: ok, nothing asked', async () => {
		const transport = hostWithFile();
		const localTransport = machineWithOpenssl();
		const interaction = scriptedInteraction([]);

		await runTestTask(basicAuthTask, { transport, localTransport, interaction });

		expect(interaction.requests).toEqual([]);
		expect(localTransport.calls).toEqual([]);
		expect(writtenContents(transport)).toEqual([]);
	});

	it('check mode asks nothing and writes nothing', async () => {
		const transport = hostWithoutFile();
		const localTransport = machineWithOpenssl();
		const interaction = scriptedInteraction([]);

		await runTestTask(basicAuthTask, { transport, localTransport, interaction, mode: { check: true } });

		expect(interaction.requests).toEqual([]);
		expect(localTransport.calls).toEqual([]);
		expect(writtenContents(transport)).toEqual([]);
	});
});

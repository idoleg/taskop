import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { maskSecret } from 'taskop-core';
import { createFakeTransport, createTestContext } from 'taskop-core/testing';
import { dockerLogin, dockerLoginCheck, toScript } from 'taskop-shell';
import { afterEach, describe, expect, it } from 'vitest';

import { docker } from '../docker.operation.ts';

import { loginAuth, loginInput } from './login.utils.ts';

// what a transport runs, not the text for people
const loginCheckScript = (registry: string): string => toScript(dockerLoginCheck.build(registry));

describe('docker.login', () => {
	const runBash = (script: string, input: string, home: string): number | null => (
		spawnSync('bash', ['-c', `set -euo pipefail; ${script}`], { input, env: { PATH: process.env.PATH, HOME: home } }).status
	);

	let home = '';

	afterEach(async () => {
		await rm(home, { recursive: true, force: true });
	});

	it('check through bash: only the stored auth of this registry counts', async () => {
		home = await mkdtemp(path.join(tmpdir(), 'taskop-docker-login-'));

		const check = loginCheckScript('registry.example.com');
		const auth = loginAuth('deployer', 'p@ss w');

		expect(runBash(check, auth, home)).not.toBe(0);

		await mkdir(path.join(home, '.docker'));
		await writeFile(path.join(home, '.docker/config.json'), JSON.stringify({
			auths: { 'registry.example.com': { auth }, 'ghcr.io': { auth: loginAuth('other', 'x') } },
		}));

		expect(runBash(check, auth, home)).toBe(0);
		expect(runBash(check, loginAuth('deployer', 'old'), home)).not.toBe(0);
		expect(runBash(loginCheckScript('ghcr.io'), auth, home)).not.toBe(0);
	});

	it('check through bash: the indented file docker writes; a credential helper means «log in again»', async () => {
		home = await mkdtemp(path.join(tmpdir(), 'taskop-docker-login-'));
		await mkdir(path.join(home, '.docker'));

		const auth = loginAuth('deployer', 'p@ss w');
		const check = loginCheckScript('registry.example.com');
		const writeConfig = async (config: unknown): Promise<void> =>
			writeFile(path.join(home, '.docker/config.json'), JSON.stringify(config, undefined, '\t'));

		await writeConfig({ auths: { 'ghcr.io': { auth: loginAuth('other', 'x') }, 'registry.example.com': { auth } } });

		expect(runBash(check, auth, home)).toBe(0);
		expect(runBash(loginCheckScript('example.com'), auth, home)).not.toBe(0);

		await writeConfig({ auths: { 'registry.example.com': {} }, credsStore: 'desktop' });

		expect(runBash(check, auth, home)).not.toBe(0);
	});

	it('the check needs no jq', () => {
		expect(dockerLoginCheck.build('registry.example.com').text).not.toMatch(/\bjq\b/);
	});

	it('the username and the password go through stdin', () => {
		expect(dockerLogin.build('registry.example.com').text)
			.toBe('read -r username && docker login --username "$username" --password-stdin -- registry.example.com');
		expect(loginInput('deployer', 'secret')).toBe('deployer\nsecret');
		expect(() => loginInput('a\nb', 'secret'))
			.toThrow(expect.objectContaining({ code: 'operations.docker.multiline-login-user', details: {} }));
	});

	it('ok when already logged in, otherwise logs in; nothing in argv', async () => {
		const transport = createFakeTransport().on('expected="$(cat)"', { exitCode: 1 });
		const { ctx } = createTestContext({ transport });
		const password = maskSecret(ctx, 'glpat-secret');

		expect(await docker(ctx).login({ registry: 'registry.example.com', username: 'deployer', password }))
			.toMatchObject({ status: 'changed' });
		expect(transport.calls.at(-1)).toMatchObject({ kind: 'exec', input: 'deployer\nglpat-secret' });
		expect(transport.texts().join('\n')).not.toContain('glpat-secret');

		const loggedIn = createFakeTransport();
		const { ctx: loggedInCtx } = createTestContext({ transport: loggedIn });

		expect(await docker(loggedInCtx).login({ registry: 'registry.example.com', username: 'deployer', password }))
			.toMatchObject({ status: 'ok' });
		expect(loggedIn.calls).toEqual([
			expect.objectContaining({ input: loginAuth('deployer', 'glpat-secret') }),
		]);
	});
});

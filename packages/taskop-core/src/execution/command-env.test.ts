import { spawnSync } from 'node:child_process';

import { RawShell, rawShell, toScript } from 'taskop-shell';
import { describe, expect, it } from 'vitest';

import type { HostContext } from '../context/index.ts';
import { local } from '../primitives/local/local.ts';
import { remote } from '../primitives/remote/remote.ts';
import { maskSecret } from '../primitives/secrets/index.ts';
import { createTestContext } from '../runner/testing/context.fake.ts';
import { createSecretMasker, toStrictScript } from '../services/index.ts';
import { createFakeTransport } from '../services/transport/transport.fake.ts';

import { buildEnvScript } from './command-env.ts';
import { SecretArgumentError } from './exec-errors.ts';
import type { RemoteSecretExpression, RemoteSecretHost } from './secrets/index.ts';

const Host: RemoteSecretHost = { name: 'web1', connection: { host: '203.0.113.10', port: 22, become: false }, vars: {} };

// a test source: the "token" comes from the environment, the value is printed by a command
const remoteSecret = (label: string, command: string, prepare?: (ctx: HostContext) => Promise<void>): RemoteSecretExpression => ({
	label,
	environment: () => rawShell`SOURCE_TOKEN=token-of-source`,
	expression: () => new RawShell([{ kind: 'code', text: command }], false),
	prepare,
});

const bash = (script: string): ReturnType<typeof spawnSync> =>
	spawnSync('bash', ['-c', toStrictScript(script)], { encoding: 'utf8' });

describe('buildEnvScript', () => {
	it('separate assignment and export, the environment of a source once, plain values quoted', () => {
		const masker = createSecretMasker();
		const { script, display, viaStdin } = buildEnvScript(
			{
				DATABASE_URL: remoteSecret('server-op:op://vault/db/url', 'printf %s "$SOURCE_TOKEN"'),
				REDIS_URL: remoteSecret('server-op:op://vault/redis/url', 'printf redis'),
				MODE: 'two words',
			},
			rawShell`docker compose up -d`,
			{ host: Host, masker },
		);

		expect(script.text).toBe([
			'SOURCE_TOKEN=token-of-source',
			'DATABASE_URL="$(printf %s "$SOURCE_TOKEN")"',
			'export DATABASE_URL',
			'REDIS_URL="$(printf redis)"',
			'export REDIS_URL',
			`MODE='two words'`,
			'export MODE',
			'docker compose up -d',
		].join('\n'));
		expect(display).toContain('DATABASE_URL=<remote:server-op:op://vault/db/url>\nexport DATABASE_URL');
		expect(viaStdin).toBe(false);
	});

	it('through bash: the command sees the exported values; a failing expression fails the command', () => {
		const masker = createSecretMasker();
		const env = (command: string): string => toScript(buildEnvScript(
			{ VALUE: remoteSecret('test:value', command), PLAIN: `it's` },
			rawShell`bash -c 'printf "%s|%s" "$VALUE" "$PLAIN"'`,
			{ host: Host, masker },
		).script);

		expect(bash(env('printf %s "$SOURCE_TOKEN"'))).toMatchObject({ status: 0, stdout: `token-of-source|it's` });
		expect(bash(env('exit 7'))).toMatchObject({ status: 7, stdout: '' });
	});

	it('a local secret is shown masked and sends the script through stdin', () => {
		const masker = createSecretMasker();

		masker.register('local-secret-value');

		const { script, display, viaStdin } = buildEnvScript({ TOKEN: 'local-secret-value' }, rawShell`deploy`, { masker });

		expect(script.text).toBe('TOKEN=local-secret-value\nexport TOKEN\ndeploy');
		expect(display).toBe('TOKEN=***\nexport TOKEN\ndeploy');
		expect(toScript(script)).toBe(`__tq1=local-secret-value\nTOKEN=\${__tq1+"$__tq1"}\nexport TOKEN\ndeploy`);
		expect(viaStdin).toBe(true);
	});

	it('rejects invalid names and a remote secret without a host', () => {
		const masker = createSecretMasker();

		expect(() => buildEnvScript({ 'MY-NAME': 'x' }, rawShell`true`, { masker }))
			.toThrow(expect.objectContaining({ code: 'core.env.invalid-names', details: { names: ['MY-NAME'] } }));
		expect(() => buildEnvScript({ URL: remoteSecret('server-op:url', 'true') }, rawShell`true`, { masker }))
			.toThrow(expect.objectContaining({ code: 'core.env.remote-secret-local', details: { label: 'server-op:url' } }));
	});
});

describe('remote with env', () => {
	it('runs the script with remote secrets, shows placeholders, prepares a source once per host', async () => {
		const transport = createFakeTransport();
		const { ctx, events, createContext } = createTestContext({ transport });
		const prepared: string[] = [];
		const prepare = async (prepareCtx: HostContext): Promise<void> => {
			prepared.push(prepareCtx.host.name);

			return Promise.resolve();
		};
		const databaseUrl = remoteSecret('server-op:op://vault/db/url', 'op read db', prepare);
		const redisUrl = remoteSecret('server-op:op://vault/redis/url', 'op read redis', prepare);

		await remote(ctx, { env: { DATABASE_URL: databaseUrl, REDIS_URL: redisUrl } })`docker compose up -d`;
		await remote(createContext('task', 'deploy:next'), { env: { DATABASE_URL: databaseUrl } })`docker compose up -d`;

		expect(prepared).toEqual(['test-host']);
		expect(transport.texts()[0]).toContain('DATABASE_URL="$(op read db)"\nexport DATABASE_URL');
		expect(transport.calls[0]).toEqual(expect.not.objectContaining({ viaStdin: expect.anything() }));
		expect(events.find((event) => event.type === 'command.started')).toMatchObject({
			command: expect.stringContaining('DATABASE_URL=<remote:server-op:op://vault/db/url>') as unknown,
			transmittedViaStdin: false,
		});
	});

	it('a local secret in env: script through stdin, masked in events, not together with input', async () => {
		const transport = createFakeTransport();
		const { ctx, events } = createTestContext({ transport });
		const token = maskSecret(ctx, 'local-token-value');

		await remote(ctx, { env: { TOKEN: token } })`deploy`;

		expect(transport.calls).toEqual([{
			kind: 'exec',
			text: 'TOKEN=local-token-value\nexport TOKEN\ndeploy',
			script: `__tq1=local-token-value\nTOKEN=\${__tq1+"$__tq1"}\nexport TOKEN\ndeploy`,
			viaStdin: true,
		}]);
		expect(JSON.stringify(events)).not.toContain('local-token-value');
		expect(events.find((event) => event.type === 'command.started')).toMatchObject({ transmittedViaStdin: true });
		await expect(remote(ctx, { env: { TOKEN: token }, input: 'data' })`deploy`).rejects
			.toMatchObject({ code: 'core.env.secret-with-input' });
	});

	it('--check: not run and not prepared, the step is named with placeholders', async () => {
		const transport = createFakeTransport();
		const { ctx, events } = createTestContext({ transport, mode: { check: true } });
		let prepared = false;
		const secret = remoteSecret('server-op:url', 'op read url', async () => {
			prepared = true;

			return Promise.resolve();
		});

		expect(await remote(ctx, { env: { URL: secret } })`deploy`).toMatchObject({ status: 'would-change', executed: false });
		expect(transport.calls).toEqual([]);
		expect(prepared).toBe(false);
		expect(events.find((event) => event.type === 'step.started'))
			.toMatchObject({ name: expect.stringContaining('<remote:server-op:url>') as unknown });
	});

	it('a remote secret as an argument is an error pointing to env; local can\'t take it', async () => {
		const { ctx } = createTestContext();
		const secret = remoteSecret('server-op:url', 'op read url');

		await expect(remote(ctx)`echo ${secret as unknown as string}`).rejects.toThrow(SecretArgumentError);
		await expect(remote(ctx)`echo ${secret as unknown as string}`).rejects
			.toMatchObject({ code: 'core.command.secret-argument', details: { kind: 'remote' } });
		await expect(local(ctx, { env: { URL: secret } })`deploy`).rejects.toMatchObject({ code: 'core.env.remote-secret-local' });
	});
});

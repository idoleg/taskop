import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { remote } from 'taskop-core';
import type { CommandEnvValue } from 'taskop-core';
import { createFakeTransport, createTestContext } from 'taskop-core/testing';
import type { FakeTransport } from 'taskop-core/testing';
import { missingPrograms, rawShell } from 'taskop-shell';
import { matches } from 'taskop-shell/testing';
import { afterEach, beforeEach, describe, expect, expectTypeOf, it } from 'vitest';

import { createOnePassword } from '../one-password.operation.ts';

// what `opInject` prints when it moved the rendered file into place
const InjectChangedMarker = 'taskop:inject-changed';

import type { OnePasswordPreflight, RemoteOnePassword } from './remote.types.ts';

const TokenFile = '/etc/taskop/op-connect-token';

const connectSecrets = (preflight?: OnePasswordPreflight): RemoteOnePassword => createOnePassword({
	name: 'server-op',
	mode: 'remote',
	connect: (host) => ({ url: `http://${String(host.vars.connectHost)}:8080`, tokenFile: TokenFile }),
	...(preflight ? { preflight } : {}),
});

const checkScripts = (transport: FakeTransport): string[] =>
	transport.scripts().filter((script) => /for program in op;|test -r|heartbeat|for reference/.test(script));

describe('createOnePassword, remote mode', () => {
	let directory: string;

	beforeEach(() => {
		directory = mkdtempSync(path.join(os.tmpdir(), 'one-password-remote-'));
	});

	afterEach(() => {
		rmSync(directory, { recursive: true, force: true });
	});

	it('a key in env: the value is read by op on the host, the source is checked once per host', async () => {
		const secrets = createOnePassword({
			name: 'server-op',
			mode: 'remote',
			connect: (host) => ({ url: `http://${String(host.vars.connectHost)}:8080`, tokenFile: TokenFile }),
		});
		const databaseUrl = secrets.key('op://Server/.env.app-api/DATABASE_URL');
		const transport = createFakeTransport();
		const { ctx, events, createContext } = createTestContext({ transport, hostName: 'web1', vars: { connectHost: '10.0.0.2' } });

		await remote(ctx, { env: { DATABASE_URL: databaseUrl } })`docker compose up -d app-api`;
		await remote(createContext('task'), { env: { DATABASE_URL: databaseUrl } })`docker compose up -d app-api`;

		const commands = transport.scripts().filter((script) => script.includes('docker compose'));

		expect(commands[0]).toBe([
			'export OP_CONNECT_HOST=http://10.0.0.2:8080',
			`OP_CONNECT_TOKEN="$(cat ${TokenFile})"`,
			'export OP_CONNECT_TOKEN',
			'DATABASE_URL="$(op read op://Server/.env.app-api/DATABASE_URL)"',
			'export DATABASE_URL',
			'docker compose up -d app-api',
		].join('\n'));
		expect(checkScripts(transport)).toEqual([
			missingPrograms.build(['op']).text,
			`test -r ${TokenFile}`,
			'curl -fsS --max-time 10 http://10.0.0.2:8080/heartbeat > /dev/null',
			expect.stringContaining('for reference in op://Server/.env.app-api/DATABASE_URL; do'),
		]);
		expect(JSON.stringify(events)).toContain('DATABASE_URL=<remote:server-op:op://Server/.env.app-api/DATABASE_URL>');
	});

	it('preflight on a host: clear errors naming the instance and the host', async () => {
		const secrets = connectSecrets();

		secrets.key('op://Server/Db/url');
		secrets.key('op://Server/Gone/key');

		const run = async (transport: FakeTransport): Promise<unknown> => {
			const { ctx } = createTestContext({ kind: 'preflight', transport, hostName: 'web1', vars: { connectHost: '10.0.0.2' } });

			return secrets.host?.(ctx, {}).catch((error: unknown) => error);
		};

		expect(await run(createFakeTransport().on(matches(missingPrograms, ['op']), { stdout: 'op\n' })))
			.toMatchObject({ code: 'operations.one-password.op-missing', details: { name: 'server-op', hostName: 'web1' } });
		expect(await run(createFakeTransport().on('test -r', { exitCode: 1 }))).toMatchObject({
			code: 'operations.one-password.token-unreadable',
			details: { name: 'server-op', path: TokenFile, hostName: 'web1' },
		});
		expect(await run(createFakeTransport().on('heartbeat', { exitCode: 7, stderr: 'Connection refused' }))).toMatchObject({
			code: 'operations.one-password.connect-unreachable',
			details: { name: 'server-op', url: 'http://10.0.0.2:8080', hostName: 'web1', detail: 'Connection refused' },
		});
		expect(await run(createFakeTransport().on('for reference', { stdout: 'op://Server/Gone/key\n' }))).toMatchObject({
			code: 'operations.one-password.unreadable-keys',
			details: { name: 'server-op', hostName: 'web1', references: ['op://Server/Gone/key'] },
		});
		expect(await run(createFakeTransport())).toBeUndefined();
	});

	it('a service account checks only signing in by default: reads count against its limit', async () => {
		const secrets = createOnePassword({
			name: 'server-op',
			mode: 'remote',
			serviceAccount: { tokenFile: '/etc/taskop/op-service-account-token' },
		});

		secrets.key('op://Server/Db/url');

		const transport = createFakeTransport();
		const { ctx } = createTestContext({ kind: 'preflight', transport });

		await secrets.host?.(ctx, {});

		expect(transport.scripts().at(-1)).toBe([
			'OP_SERVICE_ACCOUNT_TOKEN="$(cat /etc/taskop/op-service-account-token)"',
			'export OP_SERVICE_ACCOUNT_TOKEN',
			'op whoami > /dev/null',
		].join('\n'));
		expect(transport.scripts().some((script) => script.includes('for reference'))).toBe(false);
	});

	it('inject: the template goes through stdin, changed only when op rendered something new', async () => {
		writeFileSync(path.join(directory, 'app-api.env.tpl'), 'DATABASE_URL={{ op://Server/Db/url }}\n');

		const secrets = connectSecrets('auth');
		const template = secrets.template(path.join(directory, 'app-api.env.tpl'));
		const changed = createFakeTransport().on('op inject', { stdout: `${InjectChangedMarker}\n` });
		const { ctx } = createTestContext({ transport: changed, vars: { connectHost: '10.0.0.2' } });

		expect(await secrets(ctx).inject(template, { output: '/run/app-env/app-api.env' })).toMatchObject({ status: 'changed' });

		const injectCall = changed.calls.find((call) => call.kind === 'exec' && call.script.includes('op inject'));

		expect(injectCall).toMatchObject({ input: 'DATABASE_URL={{ op://Server/Db/url }}\n' });
		expect(injectCall?.kind === 'exec' && injectCall.script).toContain('chmod 0600 /run/app-env/app-api.env');

		const same = createFakeTransport();
		const { ctx: sameCtx } = createTestContext({ transport: same, vars: { connectHost: '10.0.0.2' } });

		expect(await secrets(sameCtx).inject(template, { output: '/run/app-env/app-api.env' })).toMatchObject({ status: 'ok' });

		const check = createFakeTransport();
		const { ctx: checkCtx } = createTestContext({ transport: check, mode: { check: true }, vars: { connectHost: '10.0.0.2' } });

		expect(await secrets(checkCtx).inject(template, { output: '/run/app-env/app-api.env' }))
			.toMatchObject({ status: 'would-change' });
		expect(check.scripts()).toEqual([]);
	});

	it('inject: `transform` changes the text sent to op, the declared references stay those of the file', async () => {
		writeFileSync(path.join(directory, 'redis.env.tpl'), 'URL=redis://:{{ op://Server/Redis/password }}@{{ var:HOST }}\n');

		const secrets = connectSecrets('auth');
		const template = secrets.template(path.join(directory, 'redis.env.tpl'));
		const transport = createFakeTransport();
		const { ctx } = createTestContext({ transport, vars: { connectHost: '10.0.0.2' } });

		await secrets(ctx).inject(template, {
			output: '/run/app-env/redis.env',
			transform: (content) => content.replace('{{ var:HOST }}', 'redis.test'),
		});

		expect(template.references).toEqual(['op://Server/Redis/password']);
		expect(transport.calls.find((call) => call.kind === 'exec' && call.script.includes('op inject')))
			.toMatchObject({ input: 'URL=redis://:{{ op://Server/Redis/password }}@redis.test\n' });
	});

	it('run: op run with the env file of a declared template', async () => {
		writeFileSync(path.join(directory, 'worker.env'), 'API_ID=op://Server/.env.worker/API_ID\n');

		const secrets = connectSecrets('auth');
		const envFile = secrets.template(path.join(directory, 'worker.env'));
		const transport = createFakeTransport();
		const { ctx } = createTestContext({ transport, vars: { connectHost: '10.0.0.2' } });

		expect(await secrets(ctx).run({ envFile, command: rawShell`docker compose run --rm worker`, readOnly: true }))
			.toMatchObject({ status: 'ok' });
		expect(transport.scripts().at(-1)).toContain(
			`op run --env-file <(printf '%s' 'API_ID=op://Server/.env.worker/API_ID\n') -- docker compose run --rm worker`,
		);
	});

	it('templates(glob): every matching file, declared and checked with the keys', async () => {
		mkdirSync(path.join(directory, 'web1'));
		writeFileSync(path.join(directory, 'web1/b.env.tpl'), 'B={{ op://Server/B/b }}\n');
		writeFileSync(path.join(directory, 'web1/a.env.tpl'), 'A={{ op://Server/A/a }}\n');
		writeFileSync(path.join(directory, 'web1/other.yml'), 'x: 1\n');

		const secrets = connectSecrets();
		const templates = secrets.templates('**/*.env.tpl', { cwd: directory });

		expect(templates.map((template) => path.basename(template.path))).toEqual(['a.env.tpl', 'b.env.tpl']);

		const transport = createFakeTransport();
		const { ctx } = createTestContext({ kind: 'preflight', transport, vars: { connectHost: '10.0.0.2' } });

		await secrets.host?.(ctx, {});

		expect(transport.scripts().at(-1)).toContain('for reference in op://Server/A/a op://Server/B/b; do');
	});

	it('types: a remote key has no read and fits env; a local key does not', () => {
		const remoteKey = connectSecrets().key('op://Server/Db/url');
		const localKey = createOnePassword({ name: 'client-op', mode: 'local' }).key('op://Server/Db/url');

		expectTypeOf(remoteKey).not.toHaveProperty('read');
		expectTypeOf(remoteKey).toExtend<CommandEnvValue>();
		expectTypeOf(localKey).not.toExtend<CommandEnvValue>();
	});
});

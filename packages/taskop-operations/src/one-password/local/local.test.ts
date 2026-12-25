import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { log } from 'taskop-core';
import type { SecretValue } from 'taskop-core';
import { createFakeTransport, createTestContext } from 'taskop-core/testing';
import type { FakeTransport } from 'taskop-core/testing';
import { afterEach, beforeEach, describe, expect, expectTypeOf, it } from 'vitest';

import type { OnePasswordReadFailure } from '../../shared/index.ts';
import { createOnePassword } from '../one-password.operation.ts';

const Vault: Readonly<Record<string, string>> = {
	'op://Server/Credentials/IP': '203.0.113.10',
	'op://Server/Registry/deploy-token': 'glpat-deploy-token',
	'op://Server/Db/user': 'app-user',
	'op://Server/Db/password': 'multi\nline "password"',
	// holds the text of the marker after it in the `op inject` template
	'op://Server/Tricky/value': 'before <<taskop-inject:1>> after',
};

// the fake `op`: answers `op read` from the vault above
const createOp = (): FakeTransport =>
	createFakeTransport()
		.on('op read', (script) => {
			const reference = Object.keys(Vault).find((key) => script.includes(key));

			return reference ? { stdout: Vault[reference] } : { exitCode: 1, stderr: '[ERROR] could not find item' };
		});

const readCalls = (op: FakeTransport): string[] => op.scripts().filter((script) => script.startsWith('op read'));

const readFailure = (reference: string): OnePasswordReadFailure => (
	{ code: 'operations.one-password.read-failed', params: { reference, detail: '[ERROR] could not find item' } }
);

// the fake `op` that also answers `op inject`: `{{ op://… }}` in the template from stdin replaced from the vault;
// a missing reference fails the whole inject, as the real one does
const createInjectingOp = (): FakeTransport => createInjectingOpOver(createFakeTransport());

// `transport` — with the rules of a test in front of these
const createInjectingOpOver = (transport: FakeTransport): FakeTransport => {
	const op: FakeTransport = transport
		.on('op inject', (script) => {
			// the template file exists only while the call runs
			const templatePath = /-i (\S+)$/.exec(script)?.[1] ?? '';
			const template = readFileSync(templatePath, 'utf8');
			const missing = [...template.matchAll(/\{\{ (op:\/\/[^}]+?) \}\}/g)].find(([, reference]) => Vault[reference] === undefined);

			return missing
				? { exitCode: 1, stderr: `[ERROR] could not resolve ${missing[1]}` }
				: { stdout: template.replaceAll(/\{\{ (op:\/\/[^}]+?) \}\}/g, (_, reference: string) => Vault[reference]) };
		});

	return op.on('op read', (script) => {
		const reference = Object.keys(Vault).find((key) => script.includes(key));

		return reference ? { stdout: Vault[reference] } : { exitCode: 1, stderr: '[ERROR] could not find item' };
	});
};

describe('createOnePassword, local mode, one op inject', () => {
	it('every reference in one call; values with new lines and quotes come back as they are', async () => {
		const op = createInjectingOp();
		const secrets = createOnePassword({ name: 'client-op', mode: 'local' });
		const ip = secrets.key('op://Server/Credentials/IP');
		const password = secrets.key('op://Server/Db/password');
		const user = secrets.key('op://Server/Db/user', { secret: false });
		const { ctx, events } = createTestContext({ kind: 'run', localTransport: op });

		expect(await password.read(ctx)).toBe('multi\nline "password"');
		expect(await ip.read(ctx)).toBe('203.0.113.10');
		expect(await user.read(ctx)).toBe('app-user');

		const scripts = op.scripts().filter((script) => script.startsWith('op '));

		expect(scripts).toEqual(['op whoami', expect.stringMatching(/^op inject -i \S+$/)]);
		expect(JSON.stringify(events)).not.toContain('203.0.113.10');
		// the template file is gone after the call
		expect(existsSync(/-i (\S+)$/.exec(scripts[1])?.[1] ?? '')).toBe(false);
	});

	it('a value with the text of a marker: no value cut short, the separate reads give it whole', async () => {
		const op = createInjectingOp();
		const secrets = createOnePassword({ name: 'client-op', mode: 'local' });
		const tricky = secrets.key('op://Server/Tricky/value');
		const ip = secrets.key('op://Server/Credentials/IP');
		const { ctx } = createTestContext({ kind: 'run', localTransport: op });

		expect(await tricky.read(ctx)).toBe('before <<taskop-inject:1>> after');
		expect(await ip.read(ctx)).toBe('203.0.113.10');
		expect(op.scripts().filter((script) => script.startsWith('op inject'))).toHaveLength(1);
		expect(readCalls(op)).toHaveLength(2);
	});

	it('the template is the same in every run: markers by index only', async () => {
		const templates: string[] = [];
		const op = createInjectingOpOver(createFakeTransport().on('op inject', (script) => {
			templates.push(readFileSync(/-i (\S+)$/.exec(script)?.[1] ?? '', 'utf8'));

			return { exitCode: 1 };
		}));
		const secrets = createOnePassword({ name: 'client-op', mode: 'local' });

		secrets.key('op://Server/Credentials/IP');
		await secrets.run?.(createTestContext({ kind: 'run', localTransport: op }).ctx);
		await secrets.run?.(createTestContext({ kind: 'run', localTransport: op }).ctx);

		expect(templates).toEqual([
			'<<taskop-inject:0>>{{ op://Server/Credentials/IP }}<<taskop-inject:1>>',
			'<<taskop-inject:0>>{{ op://Server/Credentials/IP }}<<taskop-inject:1>>',
		]);
	});

	it('a missing key fails the inject: the separate reads name every missing one', async () => {
		const op = createInjectingOp();
		const secrets = createOnePassword({ name: 'client-op', mode: 'local' });

		secrets.key('op://Server/Credentials/IP');
		secrets.key('op://Server/Missing/one');

		const { ctx } = createTestContext({ kind: 'run', localTransport: op });

		await expect(secrets.run?.(ctx)).rejects.toMatchObject({
			code: 'operations.one-password.load-failed',
			details: { name: 'client-op', failures: [readFailure('op://Server/Missing/one')] },
		});
		expect(readCalls(op)).toHaveLength(2);
	});
});

describe('createOnePassword, local mode', () => {
	let directory: string;

	beforeEach(() => {
		directory = mkdtempSync(path.join(os.tmpdir(), 'one-password-'));
	});

	afterEach(() => {
		rmSync(directory, { recursive: true, force: true });
	});

	it('the first read loads every declared key at once and caches them for the run', async () => {
		const op = createOp();
		const secrets = createOnePassword({ name: 'client-op', mode: 'local' });
		const ip = secrets.key('op://Server/Credentials/IP');
		const token = secrets.key('op://Server/Registry/deploy-token');
		const { ctx, createContext } = createTestContext({ kind: 'run', localTransport: op });

		expect(await ip.read(ctx)).toBe('203.0.113.10');
		expect(readCalls(op)).toEqual([
			'op read --no-newline op://Server/Credentials/IP',
			'op read --no-newline op://Server/Registry/deploy-token',
		]);

		expect(await token.read(createContext('task'))).toBe('glpat-deploy-token');
		expect(readCalls(op)).toHaveLength(2);
	});

	it('values are masked and never reach events, even with the output of `op read`', async () => {
		const op = createOp();
		const secrets = createOnePassword({ name: 'client-op', mode: 'local' });
		const token = secrets.key('op://Server/Registry/deploy-token');
		const { ctx, events } = createTestContext({ kind: 'run', localTransport: op });

		log(ctx).info(`token: ${await token.read(ctx)}`);

		expect(JSON.stringify(events)).not.toContain('glpat-deploy-token');
		expect(events.at(-1)).toMatchObject({ type: 'log', message: 'token: ***' });
	});

	it('secret: false — preloaded with the others, but not masked: strings containing it stay plain', async () => {
		const op = createOp();
		const secrets = createOnePassword({ name: 'client-op', mode: 'local' });
		const user = secrets.key('op://Server/Db/user', { secret: false });
		const token = secrets.key('op://Server/Registry/deploy-token');
		const { ctx, events } = createTestContext({ kind: 'run', localTransport: op });

		expect(await user.read(ctx)).toBe('app-user');
		expect(readCalls(op)).toHaveLength(2);

		log(ctx).info(`/home/${await user.read(ctx)}/app, ${await token.read(ctx)}`);

		expect(events.at(-1)).toMatchObject({ type: 'log', message: '/home/app-user/app, ***' });
	});

	it('secret: false loses to a secret declaration of the same reference', async () => {
		const secrets = createOnePassword({ name: 'client-op', mode: 'local' });
		const plain = secrets.key('op://Server/Db/user', { secret: false });

		secrets.key('op://Server/Db/user');

		const { ctx, events } = createTestContext({ kind: 'run', localTransport: createOp() });

		log(ctx).info(await plain.read(ctx));

		expect(events.at(-1)).toMatchObject({ type: 'log', message: '***' });
	});

	it('the preflight check loads everything before the first task', async () => {
		const op = createOp();
		const secrets = createOnePassword({ name: 'client-op', mode: 'local' });

		secrets.key('op://Server/Credentials/IP');

		const { ctx } = createTestContext({ kind: 'run', localTransport: op });

		await secrets.run?.(ctx);

		expect(secrets.name).toBe('client-op');
		expect(readCalls(op)).toEqual(['op read --no-newline op://Server/Credentials/IP']);
	});

	it('reports every missing key at once', async () => {
		const secrets = createOnePassword({ name: 'client-op', mode: 'local' });

		secrets.key('op://Server/Credentials/IP');
		secrets.key('op://Server/Missing/one');
		secrets.key('op://Server/Missing/two');

		const { ctx } = createTestContext({ kind: 'run', localTransport: createOp() });

		await expect(secrets.run?.(ctx)).rejects.toMatchObject({
			code: 'operations.one-password.load-failed',
			details: { name: 'client-op', failures: [readFailure('op://Server/Missing/one'), readFailure('op://Server/Missing/two')] },
		});
	});

	it('a read that fails not as `op` (a broken transport): its own error, after every other read has settled', async () => {
		const broken = new TypeError('transport closed');
		// the first matching rule answers: this one goes before the vault
		const op = createFakeTransport()
			.on('op read --no-newline op://Server/Db/user', () => {
				throw broken;
			})
			.on('op read', () => ({ exitCode: 1, stderr: '[ERROR] could not find item' }));
		const secrets = createOnePassword({ name: 'client-op', mode: 'local' });

		secrets.key('op://Server/Credentials/IP');
		secrets.key('op://Server/Db/user');
		secrets.key('op://Server/Missing/one');

		const { ctx } = createTestContext({ kind: 'run', localTransport: op });

		await expect(secrets.run?.(ctx)).rejects.toBe(broken);
		expect(readCalls(op)).toHaveLength(3);
	});

	it('the output of `op whoami` and `op signin` never reaches events and the log', async () => {
		const op = createOp()
			.on('op whoami', { exitCode: 1, stdout: 'Email: me@example.com\nUser ID: ABCDEF123456' })
			.on('op signin', { stdout: 'export OP_SESSION_my="session-token-123"' });
		const secrets = createOnePassword({ name: 'client-op', mode: 'local' });

		secrets.key('op://Server/Credentials/IP');

		const { ctx, events } = createTestContext({ kind: 'run', localTransport: op });

		await secrets.run?.(ctx);

		const logged = JSON.stringify(events);

		expect(logged).not.toContain('me@example.com');
		expect(logged).not.toContain('ABCDEF123456');
		expect(logged).not.toContain('session-token-123');
	});

	it('signs in when `op whoami` fails, with a clear error if that fails too', async () => {
		const signedIn = createFakeTransport()
			.on('op whoami', { exitCode: 1, stderr: 'account is not signed in' });
		const secrets = createOnePassword({ name: 'client-op', mode: 'local', account: 'my.1password.com' });

		secrets.key('op://Server/Credentials/IP');
		await secrets.run?.(createTestContext({ kind: 'run', localTransport: createInjectingOpOver(signedIn) }).ctx);

		expect(signedIn.scripts()).toEqual([
			'op whoami --account my.1password.com',
			'op signin --account my.1password.com',
			expect.stringMatching(/^op inject --account my\.1password\.com -i \S+$/),
		]);

		const refused = createOp()
			.on('op whoami', { exitCode: 1, stderr: 'account is not signed in' })
			.on('op signin', { exitCode: 1, stderr: 'app integration is off' });

		await expect(secrets.run?.(createTestContext({ kind: 'run', localTransport: refused }).ctx))
			.rejects.toMatchObject({
				code: 'operations.one-password.not-signed-in',
				details: { name: 'client-op', detail: 'app integration is off' },
			});
	});

	it('render: a declared template, its references preloaded, the result masked as a whole', async () => {
		const templatePath = path.join(directory, 'database.env.tpl');

		writeFileSync(templatePath, 'DB_USER={{ op://Server/Db/user }}\nDB_PASSWORD={{ op://Server/Db/password }}\n');

		const op = createOp();
		const secrets = createOnePassword({ name: 'client-op', mode: 'local' });
		const template = secrets.template(templatePath);
		const { ctx, events } = createTestContext({ kind: 'task', localTransport: op });

		expect(template.references).toEqual(['op://Server/Db/user', 'op://Server/Db/password']);

		const rendered = await secrets(ctx).render(template);

		expect(rendered).toBe('DB_USER=app-user\nDB_PASSWORD=multi\nline "password"\n');
		expect(JSON.stringify(events)).not.toContain('app-user');
	});

	it('render: `transform` changes the text before the references are put in', async () => {
		writeFileSync(path.join(directory, 'redis.env.tpl'), 'URL=\'redis://:{{ op://Server/Db/user }}@{{ var:HOST }}\'\n');

		const secrets = createOnePassword({ name: 'client-op', mode: 'local' });
		const [template] = secrets.templates('*.env.tpl', { cwd: directory });
		const { ctx } = createTestContext({ kind: 'task', localTransport: createOp() });

		expect(await secrets(ctx).render(template, { transform: (content) => content.replace('{{ var:HOST }}', 'redis.test') }))
			.toBe('URL=\'redis://:app-user@redis.test\'\n');
	});

	it('templates: every file matching the glob, in alphabetical order, each declared', () => {
		['b.env.tpl', 'a.env.tpl', 'other.txt'].forEach((name) => {
			writeFileSync(path.join(directory, name), `X={{ op://Server/${name}/value }}\n`);
		});

		const templates = createOnePassword({ name: 'client-op', mode: 'local' }).templates('*.tpl', { cwd: directory });

		expect(templates.map((template) => path.basename(template.path))).toEqual(['a.env.tpl', 'b.env.tpl']);
		expect(templates[0].references).toEqual(['op://Server/a.env.tpl/value']);
	});

	it('lazy: left out of the preload, a missing field fails only its own read', async () => {
		writeFileSync(path.join(directory, 'database.env.tpl'), 'DB_PASSWORD={{ op://Server/Missing/password }}\n');

		const op = createInjectingOp();
		const secrets = createOnePassword({ name: 'client-op', mode: 'local' });
		const ip = secrets.key('op://Server/Credentials/IP');
		const [template] = secrets.templates('*.env.tpl', { cwd: directory, lazy: true });
		const token = secrets.key('op://Server/Registry/deploy-token', { lazy: true });
		const { ctx } = createTestContext({ kind: 'run', localTransport: op });

		await secrets.run?.(ctx);

		expect(op.scripts().filter((script) => script.startsWith('op inject'))).toHaveLength(1);
		expect(await ip.read(ctx)).toBe('203.0.113.10');
		expect(op.scripts().join('\n')).not.toContain('deploy-token');

		await expect(secrets(ctx).render(template)).rejects.toMatchObject({
			code: 'operations.one-password.load-failed',
			details: { failures: [readFailure('op://Server/Missing/password')] },
		});
		expect(await token.read(ctx)).toBe('glpat-deploy-token');
	});

	it('lazy: the references of a template in one call on the first render, kept for the run; one `op whoami`', async () => {
		const templatePath = path.join(directory, 'database.env.tpl');

		writeFileSync(templatePath, 'DB_USER={{ op://Server/Db/user }}\nDB_PASSWORD={{ op://Server/Db/password }}\n');

		const op = createInjectingOp();
		const secrets = createOnePassword({ name: 'client-op', mode: 'local' });
		const template = secrets.template(templatePath, { lazy: true });
		const user = secrets.key('op://Server/Db/user', { lazy: true });
		const { ctx, events } = createTestContext({ kind: 'task', localTransport: op });

		expect(await secrets(ctx).render(template)).toBe('DB_USER=app-user\nDB_PASSWORD=multi\nline "password"\n');
		expect(await secrets(ctx).render(template)).toBe('DB_USER=app-user\nDB_PASSWORD=multi\nline "password"\n');
		expect(await user.read(ctx)).toBe('app-user');

		expect(op.scripts()).toEqual(['op whoami', expect.stringMatching(/^op inject -i \S+$/)]);
		expect(JSON.stringify(events)).not.toContain('app-user');
	});

	it('render: an undeclared template is an error', async () => {
		const secrets = createOnePassword({ name: 'client-op', mode: 'local' });
		const { ctx } = createTestContext({ kind: 'task', localTransport: createOp() });

		await expect(secrets(ctx).render({ path: '/tmp/other.tpl', references: [] }))
			.rejects.toMatchObject({
				code: 'operations.one-password.undeclared-template',
				details: { name: 'client-op', path: '/tmp/other.tpl' },
			});
	});

	it('types: a local key is read into a SecretValue', () => {
		const key = createOnePassword({ name: 'client-op', mode: 'local' }).key('op://Server/Credentials/IP');

		expectTypeOf(key.read).returns.toEqualTypeOf<Promise<SecretValue>>();
	});

	it('types: a key with secret: false is read into a plain string', () => {
		const key = createOnePassword({ name: 'client-op', mode: 'local' }).key('op://Server/Db/user', { secret: false });

		expectTypeOf(key.read).returns.toEqualTypeOf<Promise<string>>();
	});
});

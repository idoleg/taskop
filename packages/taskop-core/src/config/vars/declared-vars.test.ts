import { Type } from 'typebox';
import { describe, expect, it } from 'vitest';

import { SecretValueSchema } from '../../execution/index.ts';
import { maskSecret } from '../../primitives/index.ts';
import { createTestContext } from '../../runner/testing/context.fake.ts';

import { defineCheck, defineConfig, defineHost, defineModule, defineTask } from '../define/index.ts';
import { validateConfig } from '../validate/index.ts';

import { cliVar } from './cli-var.ts';
import { collectDeclaredVars, convertCliVar, toVarProblem } from './declared-vars.ts';
import { validateConfigVars } from './validate-config-vars.ts';

const schemas = {
	port: Type.Number({ default: 22 }),
	user: Type.String(),
	rules: Type.Array(Type.Object({ port: Type.Number() }), { default: [] }),
	database: Type.Optional(Type.String()),
};

describe('collectDeclaredVars', () => {
	it('takes the most specific level: the default < the config < the host < --var', () => {
		expect(collectDeclaredVars(schemas, { config: { user: 'root', port: 2200 }, host: { user: 'admin' }, cli: { port: '2222' } }))
			.toEqual({
				values: { port: 2222, user: 'admin', rules: [] },
				sources: { port: 'cli', user: 'host', rules: 'default' },
				pendingKeys: [],
				errors: [],
			});
	});

	it('reports a missing required var and values that do not fit, with the path inside the value', () => {
		expect(collectDeclaredVars(schemas, { config: {}, host: { rules: [{ port: 'ssh' }] }, cli: {} }).errors).toEqual([
			{ key: 'user', reason: 'missing' },
			{ key: 'rules', level: 'host', reason: 'invalid', path: '/0/port', detail: 'must be number' },
		]);
	});

	it('leaves a function for the run: it is checked once resolved', () => {
		const collected = collectDeclaredVars(schemas, { config: {}, host: { user: () => 'root' }, cli: {} });

		expect(collected.pendingKeys).toEqual(['user']);
		expect(collected.errors).toEqual([]);
	});

	it('a failing parse of cliVar is an error of that var', () => {
		const tables = cliVar(Type.Array(Type.String()), () => {
			throw new Error('a comma-separated list expected');
		});

		expect(collectDeclaredVars({ tables }, { config: {}, host: {}, cli: { tables: '' } }).errors).toEqual([
			{ key: 'tables', level: 'cli', reason: 'cli-parse', detail: 'a comma-separated list expected' },
		]);
	});
});

describe('convertCliVar', () => {
	it('converts numbers and booleans by the schema, parses composite ones with cliVar', () => {
		expect(convertCliVar(Type.Number(), '42')).toBe(42);
		expect(convertCliVar(Type.Boolean(), 'true')).toBe(true);
		expect(convertCliVar(Type.String(), '42')).toBe('42');
		expect(convertCliVar(cliVar(Type.Array(Type.String()), (text) => text.split(',')), 'a,b')).toEqual(['a', 'b']);
	});
});

describe('toVarProblem', () => {
	const owner = { ownerKind: 'task', owner: 'base:ufw' } as const;

	it('names the owner, the host, the var and where its value came from; a --var error names no host', () => {
		expect(toVarProblem(owner, 'web1', { key: 'rules', level: 'host', reason: 'invalid', path: '/0/port', detail: 'must be number' }))
			.toEqual({
				code: 'core.vars.invalid',
				params: {
					key: 'rules',
					level: 'host',
					ownerKind: 'task',
					owner: 'base:ufw',
					hostName: 'web1',
					path: '/0/port',
					detail: 'must be number',
				},
			});
		expect(toVarProblem(owner, 'web1', { key: 'port', level: 'cli', reason: 'invalid', detail: 'must be number' }))
			.toEqual({
				code: 'core.vars.invalid',
				params: { key: 'port', level: 'cli', ownerKind: 'task', owner: 'base:ufw', detail: 'must be number' },
			});
	});
});

describe('SecretValueSchema', () => {
	it('accepts only what came through maskSecret', () => {
		const { ctx } = createTestContext({ kind: 'run' });
		const secret = maskSecret(ctx, 'a-masked-password');

		const errorsOf = (password: string): unknown => (
			collectDeclaredVars({ password: SecretValueSchema }, { config: {}, host: { password }, cli: {} }).errors
		);

		expect(errorsOf(secret)).toEqual([]);
		expect(errorsOf('plain-password'))
			.toMatchObject([{ key: 'password', level: 'host', reason: 'invalid', detail: expect.stringContaining('not a SecretValue') }]);
	});
});

describe('validateConfigVars', () => {
	it('checks every task against every host it may run on; a task without hosts — against all of them', () => {
		const web1 = defineHost({ name: 'web1', connection: { host: '10.0.0.1' }, vars: { user: 'root' } });
		const edge = defineHost({ name: 'edge', connection: { host: '10.0.0.2' }, vars: { user: () => 'edge' } });
		const config = validateConfig(defineConfig({
			hosts: [web1, edge],
			modules: [defineModule({ name: 'base', tasks: [
				defineTask({ name: 'everywhere', vars: { user: Type.String() }, run: async () => {} }),
				defineTask({ name: 'on-web1', hosts: web1, vars: { port: Type.Number() }, run: async () => {} }),
			] })],
		}));

		expect(validateConfigVars(config)).toEqual([
			{ code: 'core.vars.missing', params: { key: 'port', ownerKind: 'task', owner: 'base:on-web1', hostName: 'web1' } },
		]);
	});

	it('a check of a module — only on the hosts of its tasks, within the hosts of the check', () => {
		const web1 = defineHost({ name: 'web1', connection: { host: '10.0.0.1' }, vars: { appDirectory: '/srv/app' } });
		const web2 = defineHost({ name: 'web2', connection: { host: '10.0.0.2' } });
		const edge = defineHost({ name: 'edge', connection: { host: '10.0.0.3' } });
		const vars = { appDirectory: Type.String() };
		const config = validateConfig(defineConfig({
			hosts: [web1, web2, edge],
			modules: [
				defineModule({ name: 'base', tasks: [defineTask({ name: 'packages', run: async () => {} })] }),
				defineModule({
					name: 'deploy',
					tasks: [defineTask({ name: 'files', hosts: [web1, web2], run: async () => {} })],
					preflight: [
						defineCheck({ name: 'disk-space', vars, host: async () => {} }),
						defineCheck({ name: 'secrets', hosts: [web1, edge], vars, host: async () => {} }),
					],
				}),
			],
		}));

		expect(validateConfigVars(config)).toEqual([
			{ code: 'core.vars.missing', params: { key: 'appDirectory', ownerKind: 'preflight', owner: 'disk-space', hostName: 'web2' } },
		]);
	});
});

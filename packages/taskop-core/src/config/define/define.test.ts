import { Type } from 'typebox';
import { describe, expect, expectTypeOf, it } from 'vitest';

import { SecretValueSchema } from '../../execution/index.ts';

import type { HostVarsContext, RunContext, VarsContext, VarsRecord } from '../../context/index.ts';
import type { SecretValue } from '../../execution/index.ts';
import { cliVar } from '../vars/index.ts';

import { defineCheck } from './define-check.ts';
import { defineConfig } from './define-config.ts';
import { defineDeferredAction } from './define-deferred-action.ts';
import { defineHost } from './define-host.ts';
import { defineTask } from './define-task.ts';
import type { DeferredAction, Task } from './define.types.ts';

const web1 = defineHost({
	name: 'web1',
	connection: { host: '10.0.0.1' },
	vars: { privateIp: '10.0.0.1', publicDomain: 'example.com' },
});

const noop = async (): Promise<void> => {};

describe('defineHost', () => {
	it('keeps the definition', () => {
		const web2 = defineHost({
			name: 'web2',
			connection: { host: '10.0.0.2', jumpHost: web1 },
			vars: { privateIp: '10.0.0.2', stacks: ['data'] },
		});

		expect(web2).toEqual({
			kind: 'host',
			name: 'web2',
			connection: { host: '10.0.0.2', jumpHost: web1 },
			bootstrapConnection: undefined,
			vars: { privateIp: '10.0.0.2', stacks: ['data'] },
		});
	});

	it('a var may be a function of HostVarsContext: a RunContext with the host and its connection', () => {
		defineHost({
			name: 'secret-host',
			connection: { host: '10.0.0.3' },
			vars: {
				postgres: async (ctx) => {
					expectTypeOf(ctx).toEqualTypeOf<HostVarsContext>();
					expectTypeOf(ctx).toExtend<RunContext>();
					expectTypeOf(ctx.host.connection.host).toEqualTypeOf<string>();

					return Promise.resolve({ port: 10001 });
				},
			},
		});
	});

	it('keeps the description of the host', () => {
		expect(defineHost({ name: 'edge', description: 'Raspberry Pi', connection: { host: 'edge' } }).description).toBe('Raspberry Pi');
	});

	it('defaults vars to an empty object', () => {
		const host = defineHost({ name: 'bare', connection: { host: 'localhost' } });

		expect(host.vars).toEqual({});
	});

	it('resolves connection values lazily with RunContext', () => {
		defineHost({
			name: 'lazy',
			connection: {
				host: async (ctx) => {
					expectTypeOf(ctx).toEqualTypeOf<RunContext>();

					return 'example.com';
				},
				port: () => 22,
			},
		});
	});
});

describe('declared task vars', () => {
	it('the second argument of run is typed by the schemas; ctx.vars is an untyped record', () => {
		const task = defineTask({
			name: 'ufw',
			hosts: web1,
			vars: {
				firewallRules: Type.Array(Type.Object({ port: Type.Number() }), { default: [] }),
				database: Type.Optional(Type.String()),
				password: SecretValueSchema,
			},
			run: async (ctx, vars) => {
				expectTypeOf(vars).toEqualTypeOf<Readonly<{
					firewallRules: { port: number }[];
					database?: string;
					password: SecretValue;
				}>>();
				expectTypeOf(ctx.vars).toEqualTypeOf<VarsRecord>();
			},
		});

		expect(Object.keys(task.vars ?? {})).toEqual(['firewallRules', 'database', 'password']);
		expectTypeOf(task).toExtend<Task>();
	});

	it('a task without vars gets an empty object', () => {
		defineTask({
			name: 'plain',
			run: async (_ctx, vars) => {
				expectTypeOf(vars).toEqualTypeOf<Readonly<Record<never, never>>>();
			},
		});
	});

	it('cliVar keeps the schema and its type', () => {
		const tables = cliVar(Type.Array(Type.String()), (text) => text.split(','));

		defineTask({
			name: 'backup',
			vars: { tables },
			run: async (_ctx, vars) => {
				expectTypeOf(vars.tables).toEqualTypeOf<string[]>();
			},
		});
		expect(tables.type).toBe('array');
	});

	it('tasks with specific vars fit into dependsOn and modules', () => {
		const typedTask = defineTask({ name: 'typed', vars: { port: Type.Number() }, run: noop });

		expectTypeOf(typedTask).toExtend<Task>();
		defineTask({ name: 'dependent', dependsOn: [typedTask], run: noop });
	});
});

describe('config vars', () => {
	it('functions get VarsContext: the other config vars are not resolved yet', () => {
		defineConfig({
			hosts: [],
			modules: [],
			vars: {
				image: async (ctx) => {
					expectTypeOf(ctx).toEqualTypeOf<VarsContext>();
					// @ts-expect-error the config vars are being resolved: there are none in this context
					expect(ctx.vars).toBeUndefined();

					return Promise.resolve('postgres:18-alpine');
				},
			},
		});
	});
});

describe('defineDeferredAction', () => {
	it('infers the payload type', () => {
		const restartServices = defineDeferredAction({
			name: 'restart-services',
			run: async (_, payloads: readonly { services: string[] }[]) => {
				expect(payloads).toBeDefined();
			},
		});

		expectTypeOf(restartServices).toEqualTypeOf<DeferredAction<{ services: string[] }>>();
	});

	it('defaults the payload to void', () => {
		const restartSsh = defineDeferredAction({ name: 'restart-ssh', run: noop });

		expectTypeOf(restartSsh).toEqualTypeOf<DeferredAction>();
	});
});

describe('defineCheck', () => {
	it('host gets its declared vars as the second argument', () => {
		const check = defineCheck({
			name: 'disk-space',
			hosts: web1,
			vars: { appDirectory: Type.String() },
			host: async (_ctx, vars) => {
				expectTypeOf(vars).toEqualTypeOf<Readonly<{ appDirectory: string }>>();
			},
		});

		expect(check).toMatchObject({ name: 'disk-space', hosts: web1 });
	});
});

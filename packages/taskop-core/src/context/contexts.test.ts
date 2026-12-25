import { describe, expect, expectTypeOf, it } from 'vitest';

import { defineDeferredAction } from '../config/index.ts';
import type { PreflightCheck } from '../config/index.ts';
import * as publicApi from '../index.ts';
import {
	ask,
	defer,
	definePrimitiveFunction,
	ensure,
	facts,
	hostMemo,
	local,
	log,
	maskSecret,
	remote,
	runMemo,
} from '../primitives/index.ts';
import { createTestContext } from '../runner/testing/context.fake.ts';

import { ContextExpiredError } from './context-expired-error.ts';
import type {
	AnyContext,
	ChangeContext,
	DeferredActionContext,
	HostContext,
	PreflightContext,
	RunContext,
	TaskContext,
} from './context.types.ts';
import { defineOperation } from './define-operation.ts';
import type { Operation } from './define-operation.ts';

type FunctionKeys<Value> = { [Key in keyof Value]-?: Value[Key] extends (...args: never[]) => unknown ? Key : never }[keyof Value];

const noop = async (): Promise<void> => {};

describe('contexts', () => {
	it('have no function fields', () => {
		expectTypeOf<FunctionKeys<RunContext>>().toBeNever();
		expectTypeOf<FunctionKeys<PreflightContext>>().toBeNever();
		expectTypeOf<FunctionKeys<TaskContext>>().toBeNever();
		expectTypeOf<FunctionKeys<DeferredActionContext>>().toBeNever();
	});

	it('are frozen data', () => {
		const { ctx } = createTestContext({ name: 'base:sshd', hostName: 'web1', vars: { port: 22 } });

		expect(ctx).toMatchObject({ kind: 'task', taskId: 'base:sshd', host: { name: 'web1' }, vars: { port: 22 } });
		expect(Object.isFrozen(ctx)).toBe(true);
		expect(Object.isFrozen(ctx.host)).toBe(true);
		expect(Object.isFrozen(ctx.vars)).toBe(true);
	});

	it('of the vars of a host: the run and the connection of the host, with the services of the run', async () => {
		const { ctx } = createTestContext({ kind: 'hostVars', hostName: 'edge', connection: { host: '192.0.2.5' } });

		expect(ctx).toMatchObject({ kind: 'run', host: { name: 'edge', connection: { host: '192.0.2.5', port: 22 } } });
		expect(Object.isFrozen(ctx.host)).toBe(true);
		expect(await runMemo(ctx).getOrSet('key', async () => 'value')).toBe('value');
	});

	it('do not expose services through the public API', () => {
		expect('getServices' in publicApi).toBe(false);
		expect('definePrimitive' in publicApi).toBe(false);
		expect('definePrimitiveFunction' in publicApi).toBe(false);
		expect('bindContext' in publicApi).toBe(false);
	});
});

describe('defineOperation', () => {
	it('returns the same API within a context and a new one in the next task', () => {
		const counter = defineOperation((ctx) => ({ taskId: ctx.kind === 'task' ? ctx.taskId : ctx.actionName }));
		const fakeRun = createTestContext({ name: 'base:first' });
		const next = fakeRun.createContext('task', 'base:second');

		expect(counter(fakeRun.ctx)).toBe(counter(fakeRun.ctx));
		expect(counter(next)).not.toBe(counter(fakeRun.ctx));
		expect(counter(next).taskId).toBe('base:second');
	});

	it('creates the API lazily, only when called', () => {
		let created = 0;
		const operation = defineOperation(() => {
			created += 1;

			return {};
		});

		expect(created).toBe(0);
		operation(createTestContext().ctx);
		expect(created).toBe(1);
	});

	it('throws ContextExpiredError for a context of a finished task', () => {
		const operation = defineOperation(() => ({}));
		const { ctx, expire } = createTestContext({ name: 'base:sshd', hostName: 'web1' });

		expire();

		expect(() => operation(ctx)).toThrow(ContextExpiredError);
		expect(() => operation(ctx)).toThrow(expect.objectContaining({
			code: 'core.context.expired',
			details: { kind: 'task', hostName: 'web1', taskId: 'base:sshd' },
		}));
	});

	it('expired context also stops primitives captured earlier', async () => {
		const { ctx, expire } = createTestContext();
		const shell = remote(ctx);

		expire();

		await expect(shell`true`).rejects.toThrow(ContextExpiredError);
		expect(() => log(ctx)).toThrow(ContextExpiredError);
	});

	it('expired context stops the APIs of primitives kept in variables', async () => {
		const { ctx, expire, events } = createTestContext();
		const logger = log(ctx);
		const questions = ask(ctx);
		const memo = runMemo(ctx);
		const hostStore = hostMemo(ctx);

		expire();

		expect(() => logger.info('after the task')).toThrow(ContextExpiredError);
		await expect(questions.confirm({ message: 'continue?' })).rejects.toThrow(ContextExpiredError);
		expect(() => memo.get('key')).toThrow(ContextExpiredError);
		expect(() => hostStore.get('key')).toThrow(ContextExpiredError);
		expect(events).toEqual([]);
	});

	it('rejects contexts not created by the runner', () => {
		const forged = { kind: 'task', taskId: 'x', host: { name: 'h' }, vars: {} } as unknown as TaskContext;

		expect(() => log(forged)).toThrow(expect.objectContaining({ code: 'core.context.unbound' }));
	});

	it('infers the API type from the factory and defaults the context to tasks and deferred actions', () => {
		const operation = defineOperation((ctx) => {
			expectTypeOf(ctx).toEqualTypeOf<ChangeContext>();

			return { ping: (): string => 'pong' };
		});

		expectTypeOf(operation).toEqualTypeOf<Operation<ChangeContext, { ping: () => string }>>();
	});

	it('takes the context type from an annotation', () => {
		const operation = defineOperation((ctx: PreflightContext) => ctx.host.name);

		expectTypeOf(operation).parameter(0).toEqualTypeOf<PreflightContext>();
	});

	it('adds properties to the operation, including the read-only `name` of a function', async () => {
		const checked: string[] = [];
		const source = defineOperation((ctx: AnyContext) => ({ kind: ctx.kind }), {
			name: 'client-op',
			run: async (ctx: RunContext): Promise<void> => {
				checked.push(ctx.kind);
			},
			get label(): string {
				return `${this.name}:label`;
			},
		});
		const fakeRun = createTestContext();
		const check: PreflightCheck = source;

		await check.run?.(fakeRun.createContext('run'));

		expect(source.name).toBe('client-op');
		expect(source.label).toBe('client-op:label');
		expect(checked).toEqual(['run']);
		expect(source(fakeRun.ctx)).toBe(source(fakeRun.ctx));
		expectTypeOf(source.name).toEqualTypeOf<string>();
	});
});

describe('definePrimitiveFunction', () => {
	it('runs on every call with the services of the context: nothing is memoized', () => {
		const calls: string[] = [];
		const record = definePrimitiveFunction((ctx: TaskContext, { events }, label: string): number => {
			calls.push(`${ctx.taskId}:${label}:${events.location.hostName}`);

			return calls.length;
		});
		const { ctx } = createTestContext({ hostName: 'web1', name: 'base:sshd' });

		expect(record(ctx, 'first')).toBe(1);
		expect(record(ctx, 'first')).toBe(2);
		expect(calls).toEqual(['base:sshd:first:web1', 'base:sshd:first:web1']);
	});

	it('throws ContextExpiredError for a finished context', () => {
		const action = definePrimitiveFunction((_ctx: TaskContext, _services, value: number): number => value);
		const { ctx, expire } = createTestContext();

		expire();

		expect(() => action(ctx, 1)).toThrow(ContextExpiredError);
	});

	it('keeps the context, the arguments and generics of the implementation', () => {
		const identity = definePrimitiveFunction(<Value>(_ctx: TaskContext, _services: unknown, value: Value): Value => value);

		expectTypeOf(identity).parameters.toEqualTypeOf<[TaskContext, unknown]>();
		expectTypeOf(identity(createTestContext().ctx, 'text')).toEqualTypeOf<string>();
	});
});

describe('which context a function accepts', () => {
	const fakeRun = createTestContext();
	const runCtx = fakeRun.createContext('run');
	const preflightCtx = fakeRun.createContext('preflight');
	const taskCtx = fakeRun.ctx;
	const deferredCtx = fakeRun.createContext('deferred');
	const action = defineDeferredAction({ name: 'restart', run: noop });
	const operation = defineOperation(() => ({}));

	it('log, runMemo, maskSecret and local accept every context', () => {
		[runCtx, preflightCtx, taskCtx, deferredCtx].forEach((ctx) => {
			expect(log(ctx)).toBeDefined();
			expect(runMemo(ctx)).toBeDefined();
			expect(maskSecret(ctx, 'a-long-secret')).toBe('a-long-secret');
			expect(local(ctx)).toBeTypeOf('function');
		});
	});

	it('remote, facts and hostMemo need a host', () => {
		expectTypeOf(remote).parameter(0).toEqualTypeOf<HostContext>();
		expectTypeOf(facts).parameter(0).toEqualTypeOf<HostContext>();
		expectTypeOf(hostMemo).parameter(0).toEqualTypeOf<HostContext>();

		// @ts-expect-error there is no host while connecting
		expect(() => remote(runCtx)).toThrow();
		// @ts-expect-error a RunContext has no host
		expect(() => hostMemo(runCtx))
			.toThrow(expect.objectContaining({ code: 'core.context.not-host', details: { functionName: 'hostMemo' } }));
		remote(preflightCtx);
		remote(deferredCtx);
	});

	it('ensure and operations need a task or a deferred action', () => {
		expectTypeOf(ensure).parameter(0).toEqualTypeOf<ChangeContext>();

		// @ts-expect-error preflight may not change anything
		operation(preflightCtx);
		// @ts-expect-error a RunContext has no host
		operation(runCtx);
		operation(deferredCtx);
	});

	it('defer is available only in tasks', () => {
		defer(taskCtx, action);
		expect(fakeRun.deferredRequests()).toMatchObject([{ action }]);
		// @ts-expect-error a deferred action cannot defer another one
		defer(deferredCtx, action);
		// @ts-expect-error preflight has no tasks
		defer(preflightCtx, action);
	});

	it('remote has no modifier methods, only options', () => {
		expectTypeOf<keyof ReturnType<typeof remote>>().toBeNever();
	});
});

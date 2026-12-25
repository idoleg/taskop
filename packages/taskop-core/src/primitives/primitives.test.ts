import { Buffer } from 'node:buffer';

import type { RawShell } from 'taskop-shell';
import { raw } from 'taskop-shell';
import { describe, expect, expectTypeOf, it } from 'vitest';

import { getServices } from '../context/index.ts';
import type { SecretValue } from '../execution/index.ts';
import { createTestContext } from '../runner/testing/context.fake.ts';
import { CoreError } from '../shared/index.ts';

import { log } from './log/log.ts';
import { hostMemo, runMemo } from './memo/memo.ts';
import { maskSecret } from './secrets/index.ts';

describe('log', () => {
	it('emits log events with the host and task of the context', () => {
		const fakeRun = createTestContext({ hostName: 'web1', name: 'base:sshd' });

		log(fakeRun.ctx).info('done');
		log(fakeRun.createContext('deferred', 'restart-ssh')).info('restarting');
		log(fakeRun.createContext('run')).warn('no host');

		const [taskLog, actionLog, runLog] = fakeRun.events;

		expect(taskLog).toMatchObject({ type: 'log', level: 'info', message: 'done', hostName: 'web1', taskId: 'base:sshd' });
		expect(actionLog).toMatchObject({ type: 'log', level: 'info', message: 'restarting', hostName: 'web1', actionName: 'restart-ssh' });
		expect(actionLog).not.toHaveProperty('taskId');
		expect(runLog).toMatchObject({ type: 'log', level: 'warn', message: 'no host' });
		// no location fields at all, not even `undefined` ones
		expect(Object.keys(runLog)).toEqual(expect.not.arrayContaining(['hostName', 'taskId', 'actionName']));
	});

	it('the fields of the event win over the location: deferred.requested keeps the requested action', () => {
		const fakeRun = createTestContext({ hostName: 'web1', kind: 'deferred', name: 'restart-docker' });

		getServices(fakeRun.ctx).events.emit({ type: 'deferred.requested', actionName: 'restart-ssh' });

		expect(fakeRun.events).toMatchObject([{ type: 'deferred.requested', hostName: 'web1', actionName: 'restart-ssh' }]);
	});
});

describe('runMemo', () => {
	it('is shared by every context of the run', () => {
		const fakeRun = createTestContext();
		const key = {};

		runMemo(fakeRun.createContext('run')).set(key, 'cached');

		expect(runMemo(fakeRun.ctx).get(key)).toBe('cached');
		expect(runMemo(fakeRun.createContext('deferred')).getOrSet(key, () => 'other')).toBe('cached');
	});

	it('getOrSet creates the value once', () => {
		const { ctx } = createTestContext();
		let created = 0;
		const create = (): number => {
			created += 1;

			return created;
		};

		expect(runMemo(ctx).getOrSet('key', create)).toBe(1);
		expect(runMemo(ctx).getOrSet('key', create)).toBe(1);
		expect(created).toBe(1);
	});

	it('getOrSet forgets a rejected promise, so the next call retries', async () => {
		const { ctx } = createTestContext();
		const memo = runMemo(ctx);

		await expect(memo.getOrSet('secrets', async () => Promise.reject(new Error('op is locked')))).rejects.toThrow('op is locked');
		expect(memo.has('secrets')).toBe(false);
		expect(await memo.getOrSet('secrets', async () => 'loaded')).toBe('loaded');
	});
});

describe('hostMemo', () => {
	it('is shared by the preflight, tasks and deferred actions of the host', () => {
		const fakeRun = createTestContext();
		const key = {};

		hostMemo(fakeRun.createContext('preflight')).set(key, 'cached');

		expect(hostMemo(fakeRun.ctx).get(key)).toBe('cached');
		expect(hostMemo(fakeRun.createContext('deferred')).getOrSet(key, () => 'other')).toBe('cached');
	});

	it('is a store of its own, not the run memo', () => {
		const { ctx } = createTestContext();

		runMemo(ctx).set('key', 'run');

		expect(hostMemo(ctx).has('key')).toBe(false);
	});
});

describe('log.table', () => {
	it('emits a log.table event with the table as a structure', () => {
		const fakeRun = createTestContext({ hostName: 'web1' });

		log(fakeRun.ctx).table({
			title: 'Containers',
			columns: [{ key: 'name', label: 'Name' }, { key: 'restarts', label: 'Restarts', align: 'right' }],
			rows: [{ name: 'api', restarts: 3 }],
			level: 'warn',
		});
		log(fakeRun.ctx).table({ columns: [{ key: 'name', label: 'Name' }], rows: [] });

		expect(fakeRun.events).toMatchObject([
			{
				type: 'log.table',
				level: 'warn',
				title: 'Containers',
				columns: [{ key: 'name', label: 'Name' }, { key: 'restarts', label: 'Restarts', align: 'right' }],
				rows: [{ name: 'api', restarts: 3 }],
				hostName: 'web1',
			},
			{ type: 'log.table', level: 'info', columns: [{ key: 'name', label: 'Name' }], rows: [] },
		]);
		expect(fakeRun.events[1]).toEqual(expect.not.objectContaining({ title: expect.anything() }));
	});

	it('masks secrets in the cells', () => {
		const fakeRun = createTestContext();
		const secret = maskSecret(fakeRun.ctx, 'deploy-token-value');

		log(fakeRun.ctx).table({ columns: [{ key: 'value', label: 'Value' }], rows: [{ value: `token ${secret}` }] });

		expect(fakeRun.events).toMatchObject([{ rows: [{ value: 'token ***' }] }]);
	});

	it('rows are checked by the keys of the columns', () => {
		const table = log(createTestContext().ctx).table;
		const columns = [{ key: 'name', label: 'Name' }, { key: 'size', label: 'Size' }] as const;

		expectTypeOf(table).toBeCallableWith({ columns, rows: [{ name: 'a', size: 1 }] });
		// @ts-expect-error — `size` is missing
		table({ columns, rows: [{ name: 'a' }] });
		// @ts-expect-error — `extra` is not a column
		table({ columns, rows: [{ name: 'a', size: 1, extra: true }] });
		// @ts-expect-error — a cell is a string or a number
		table({ columns, rows: [{ name: 'a', size: true }] });
	});
});

describe('log.dump', () => {
	it('emits a log.dump event, info by default, with the value as plain JSON', () => {
		const fakeRun = createTestContext({ hostName: 'web1' });

		log(fakeRun.ctx).dump({ name: 'api', ports: [80, 443], up: true, note: null }, { title: 'container' });
		log(fakeRun.ctx).dump('just a string', { level: 'debug' });

		expect(fakeRun.events).toEqual([
			expect.objectContaining({
				type: 'log.dump',
				level: 'info',
				title: 'container',
				value: { name: 'api', ports: [80, 443], up: true, note: null },
				hostName: 'web1',
			}),
			expect.objectContaining({ type: 'log.dump', level: 'debug', value: 'just a string' }),
		]);
		expect(fakeRun.events[1]).toEqual(expect.not.objectContaining({ title: expect.anything() }));
	});

	it('what JSON has no place for becomes a marker; a cycle does not hang, a shared object is shown twice', () => {
		const fakeRun = createTestContext();
		const shared = { id: 1 };
		const cyclic: Record<string, unknown> = { name: 'loop' };

		cyclic.self = cyclic;

		const dumpValue = (value: unknown): unknown => {
			log(fakeRun.ctx).dump(value);

			const event = fakeRun.events.at(-1);

			return event?.type === 'log.dump' ? event.value : undefined;
		};

		expect(dumpValue({
			missing: undefined,
			date: new Date('2026-10-25T12:00:00Z'),
			invalid: new Date(Number.NaN),
			pattern: /^a+$/u,
			big: 12n,
			infinite: Number.POSITIVE_INFINITY,
			notANumber: Number.NaN,
			run: function restart() {},
			symbol: Symbol('id'),
			buffer: Buffer.from('abc'),
		})).toStrictEqual({
			date: '2026-10-25T12:00:00.000Z',
			invalid: '[Invalid Date]',
			pattern: '/^a+$/u',
			big: '12n',
			infinite: '[Infinity]',
			notANumber: '[NaN]',
			run: '[Function restart]',
			symbol: 'Symbol(id)',
			buffer: '<Buffer 3 B>',
		});
		// a field set to `undefined` is left out, as in JSON; an item of an array keeps its place
		expect(dumpValue({ list: [undefined], value: undefined })).toStrictEqual({ list: ['[undefined]'] });
		expect(dumpValue(undefined)).toBe('[undefined]');
		expect(dumpValue(cyclic)).toEqual({ name: 'loop', self: '[Circular]' });
		expect(dumpValue([shared, shared])).toEqual([{ id: 1 }, { id: 1 }]);
		expect(dumpValue(new Map([['a', 1], ['b', 2]]))).toEqual({ a: 1, b: 2 });
		expect(dumpValue(new Map([[{ id: 1 }, 'x']]))).toEqual([[{ id: 1 }, 'x']]);
		expect(dumpValue(new Set(['a', 'b']))).toEqual(['a', 'b']);
		expect(dumpValue(new Error('boom', { cause: new TypeError('inner') })))
			.toEqual({ name: 'Error', message: 'boom', cause: { name: 'TypeError', message: 'inner' } });
		expect(dumpValue(new CoreError('core.duration.invalid', { value: 'soon' })))
			.toEqual({ name: 'CoreError', message: 'core.duration.invalid', code: 'core.duration.invalid', details: { value: 'soon' } });
	});

	it('limits the depth, the length of arrays and of strings', () => {
		const fakeRun = createTestContext();
		const deep = Array.from({ length: 10 }).reduce<unknown>((inner) => ({ inner }), 'bottom');

		log(fakeRun.ctx).dump({ deep, items: Array.from({ length: 105 }, (_, index) => index), text: 'x'.repeat(2005) });

		const event = fakeRun.events[0];
		const value = event.type === 'log.dump' ? event.value as Record<string, unknown> : {};

		expect(JSON.stringify(value.deep)).toContain('"[Object]"');
		expect(value.items).toHaveLength(101);
		expect((value.items as unknown[]).at(-1)).toEqual({ '…': 5 });
		expect(value.text).toBe(`${'x'.repeat(2000)}…+5`);
	});

	it('a secret is *** — in a value, in a key, and a branded value too short to mask; a remote secret by its label', () => {
		const fakeRun = createTestContext();
		const token = maskSecret(fakeRun.ctx, 'deploy-token-value');
		// shorter than the masker takes: only the brand tells it is a secret
		const pin = maskSecret(fakeRun.ctx, 'q7z');
		const remoteSecret = {
			label: 'server-op:op://web/db/password',
			environment: (): RawShell => raw(''),
			expression: (): RawShell => raw(''),
		};

		log(fakeRun.ctx).dump({ token, pin, url: `https://${token}@host`, [token]: 'as a key', password: remoteSecret });

		expect(fakeRun.events.at(-1)).toMatchObject({
			type: 'log.dump',
			value: {
				'token': '***',
				'pin': '***',
				'url': 'https://***@host',
				'***': 'as a key',
				'password': '<remote:server-op:op://web/db/password>',
			},
		});
		expect(JSON.stringify(fakeRun.events)).not.toContain('deploy-token-value');
	});
});

describe('maskSecret', () => {
	it('masks the value in every following event', () => {
		const fakeRun = createTestContext();
		const secret = maskSecret(fakeRun.ctx, 'deploy-token-value');

		log(fakeRun.ctx).info(`token: ${secret}`);

		expect(fakeRun.events).toMatchObject([{ type: 'log', message: 'token: ***' }]);
	});

	it('warns about values too short to mask', () => {
		const fakeRun = createTestContext();

		maskSecret(fakeRun.ctx, 'abc');

		expect(fakeRun.events).toMatchObject([{ type: 'log', level: 'warn' }]);
		expect(JSON.stringify(fakeRun.events)).not.toContain('abc');
	});

	it('is the only way to get a SecretValue', () => {
		const { ctx } = createTestContext();

		expectTypeOf(maskSecret(ctx, 'value-1234')).toEqualTypeOf<SecretValue>();

		// @ts-expect-error a plain string is not a SecretValue
		const forged: SecretValue = 'value-1234';

		expect(forged).toBe('value-1234');
	});
});

import { Type } from 'typebox';
import { describe, expect, expectTypeOf, it } from 'vitest';

import { defineCheck, defineTask } from '../../config/index.ts';
import { log } from '../../primitives/index.ts';

import { runTestCheck, runTestTask } from './run-test-task.fake.ts';

const backup = defineTask({
	name: 'backup',
	vars: { database: Type.String(), retries: Type.Number({ default: 3 }) },
	run: async (ctx, vars) => {
		log(ctx).info(`${vars.database} × ${vars.retries}, ${String(ctx.vars.extra)}`);
	},
});

describe('runTestTask', () => {
	it('gives run the declared vars with their defaults, and ctx.vars everything that was given', async () => {
		const { events, vars } = await runTestTask(backup, { vars: { database: 'cms-db', extra: 'seen' } });

		expect(vars).toEqual({ database: 'cms-db', retries: 3 });
		expect(events).toContainEqual(expect.objectContaining({ type: 'log', message: 'cms-db × 3, seen' }));
	});

	it('checks the vars against the schemas like a plan does; --var of the mode is converted', async () => {
		await expect(runTestTask(backup, { vars: { retries: 1 } })).rejects.toMatchObject({
			code: 'core.vars.validation',
			details: { errors: [{ code: 'core.vars.missing', params: { key: 'database', owner: 'backup' } }] },
		});
		await expect(runTestTask(backup, { vars: { database: 'cms-db' }, mode: { vars: { retries: '5' } } }))
			.resolves.toMatchObject({ vars: { retries: 5 } });
	});

	it('types the declared vars', () => {
		expectTypeOf(runTestTask(backup, { vars: { database: 'cms-db' } })).toBeObject();
		// @ts-expect-error `database` is a string
		void runTestTask(backup, { vars: { database: 1 } }).catch(() => undefined);
	});
});

describe('runTestCheck', () => {
	it('calls host of the check with its declared vars', async () => {
		const seen: unknown[] = [];
		const check = defineCheck({
			name: 'disk',
			vars: { minimum: Type.Number({ default: 5 }) },
			host: async (_ctx, vars) => {
				seen.push(vars);
			},
		});

		await runTestCheck(check);

		expect(seen).toEqual([{ minimum: 5 }]);
	});
});

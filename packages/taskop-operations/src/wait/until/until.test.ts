import { createTestContext } from 'taskop-core/testing';
import { describe, expect, it } from 'vitest';

import { WaitTimeoutError } from '../wait.errors.ts';
import { wait } from '../wait.operation.ts';

describe('wait.until', () => {
	it('repeats until the condition is true', async () => {
		const { ctx } = createTestContext();
		let calls = 0;

		await wait(ctx).until(async () => {
			calls += 1;

			return calls === 3;
		}, { attempts: 5, delay: 0 });

		expect(calls).toBe(3);
	});

	it('fails after the last attempt', async () => {
		const { ctx } = createTestContext();

		await expect(wait(ctx).until(async () => false, { attempts: 2, delay: 0, description: 'connect' }))
			.rejects.toThrow(WaitTimeoutError);
	});

	it('stops on ctx.signal', async () => {
		const controller = new AbortController();
		const { ctx } = createTestContext({ signal: controller.signal });

		const waiting = wait(ctx).until(async () => {
			controller.abort();

			return false;
		}, { attempts: 10, delay: '1m' });

		await expect(waiting).rejects.toThrow(/abort/i);
	});
});

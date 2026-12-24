import { describe, expect, it } from 'vitest';

import { limitConcurrency } from './limit-concurrency.ts';

const deferred = (): { promise: Promise<void>; resolve: () => void } => {
	let resolve = (): void => undefined;
	const promise = new Promise<void>((done) => {
		resolve = done;
	});

	return { promise, resolve };
};

describe('limitConcurrency', () => {
	it('runs at most the limit at once, the rest in the order they came', async () => {
		const limit = limitConcurrency(2);
		const gates = [deferred(), deferred(), deferred(), deferred()];
		const started: number[] = [];
		const results = gates.map(async ({ promise }, index) => limit(async () => {
			started.push(index);
			await promise;

			return index;
		}));

		await Promise.resolve();
		expect(started).toEqual([0, 1]);

		gates[1].resolve();
		await results[1];
		await Promise.resolve();
		expect(started).toEqual([0, 1, 2]);

		gates.forEach(({ resolve }) => resolve());
		expect(await Promise.all(results)).toEqual([0, 1, 2, 3]);
		expect(started).toEqual([0, 1, 2, 3]);
	});

	it('a failure frees the slot and reaches its caller', async () => {
		const limit = limitConcurrency(1);

		await expect(limit(async () => Promise.reject(new Error('boom')))).rejects.toThrow('boom');
		expect(await limit(async () => 'next')).toBe('next');
	});

	it('a newcomer does not take the slot a waiting one was given', async () => {
		const limit = limitConcurrency(1);
		const first = deferred();
		const order: string[] = [];
		const running = limit(async () => {
			await first.promise;
			order.push('first');
		});
		const waiting = limit(async () => {
			order.push('waiting');
		});

		first.resolve();
		await running;

		const newcomer = limit(async () => {
			order.push('newcomer');
		});

		await Promise.all([waiting, newcomer]);
		expect(order).toEqual(['first', 'waiting', 'newcomer']);
	});
});

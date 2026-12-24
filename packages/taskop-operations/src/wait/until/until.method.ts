import { setTimeout as sleep } from 'node:timers/promises';

import { parseDuration } from 'taskop-core';
import type { ChangeContext } from 'taskop-core';

import { WaitTimeoutError } from '../wait.errors.ts';

import type { UntilOptions } from './until.types.ts';

export const waitUntil = async (
	ctx: ChangeContext,
	condition: () => Promise<boolean>,
	{ attempts, delay, description }: UntilOptions,
): Promise<void> => {
	const delayMs = parseDuration(delay);

	const attempt = async (number: number): Promise<void> => {
		if (await condition()) {
			return;
		}

		if (number >= attempts) {
			throw new WaitTimeoutError(description, attempts);
		}

		await sleep(delayMs, undefined, { signal: ctx.signal });
		await attempt(number + 1);
	};

	await attempt(1);
};

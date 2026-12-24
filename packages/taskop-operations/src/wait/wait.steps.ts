import { ensure, parseDuration } from 'taskop-core';
import type { ChangeContext, Duration, StepResult } from 'taskop-core';

import { waitUntil } from './until/until.method.ts';
import { attemptsFor } from './wait.utils.ts';

const DefaultTimeout = '60s';
const DefaultInterval = '1s';

// One probe as the check: already reachable — `ok` without waiting; in `--check` nothing is awaited.
export const waitFor = async (
	ctx: ChangeContext,
	name: string,
	probe: () => Promise<boolean>,
	{ timeout = DefaultTimeout, interval = DefaultInterval }: { timeout?: Duration; interval?: Duration },
): Promise<StepResult> =>
	ensure(ctx, {
		name,
		check: probe,
		apply: async () => {
			await waitUntil(ctx, probe, {
				attempts: attemptsFor(parseDuration(timeout), parseDuration(interval)),
				delay: interval,
				description: name,
			});

			// waiting changes nothing on the host
			return false;
		},
	});

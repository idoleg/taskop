import type { StepResult } from 'taskop-core';

import type { WaitHttpOptions } from './http/http.types.ts';
import type { WaitPortOptions } from './port/port.types.ts';
import type { UntilOptions } from './until/until.types.ts';

export interface WaitApi {
	/**
	 * Repeats `condition` until it returns `true`, `delay` apart; after `attempts` it fails with `operations.wait.timeout`.
	 * Stops on `ctx.signal`. Not a step: it runs in `--check` too.
	 * @example
	 * await wait(ctx).until(
	 * 	async () => (await probe(ctx).units(['app'])).every(({ active }) => active),
	 * 	{ attempts: 30, delay: '2s', description: 'app is active' },
	 * );
	 */
	until: (condition: () => Promise<boolean>, options: UntilOptions) => Promise<void>;
	/**
	 * A TCP port accepting connections, on the host itself by default: `ok` when it already does, otherwise it is tried
	 * every `interval` (1s) up to `timeout` (60s). Nothing is awaited in `--check`.
	 * @example
	 * await wait(ctx).port({ port: 5432, timeout: '2m' });
	 */
	port: (options: WaitPortOptions) => Promise<StepResult>;
	/**
	 * A URL answering with `status` (200 by default), checked with curl on the host the same way as `port`.
	 * @example
	 * await wait(ctx).http({ url: 'http://127.0.0.1:8080/health', timeout: '90s' });
	 */
	http: (options: WaitHttpOptions) => Promise<StepResult>;
}

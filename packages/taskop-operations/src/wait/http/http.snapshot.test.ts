import { createFakeTransport, snapshotSteps } from 'taskop-core/testing';
import { describe, expect, it } from 'vitest';

import { wait } from '../wait.operation.ts';

describe('wait.http', () => {
	it('answers on the third attempt', async () => {
		let attempts = 0;
		// `curl -w '%{http_code}'`: 000 while nothing listens
		const transport = createFakeTransport().on('curl', () => {
			attempts += 1;

			return { stdout: attempts < 3 ? '000' : '200' };
		});
		const snapshot = await snapshotSteps(
			async (ctx) => wait(ctx).http({ url: 'http://localhost:8080/heartbeat', interval: 0, timeout: '1s' }),
			{ transport },
		);

		await expect(snapshot.text).toMatchFileSnapshot('__snapshots__/http.ready.snap.txt');
	});
});

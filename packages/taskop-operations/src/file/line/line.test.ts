import { createFakeTransport, createTestContext } from 'taskop-core/testing';
import { describe, expect, it } from 'vitest';

import { answerFile } from '../file-state.fake.ts';
import { file } from '../file.operation.ts';

// What the method sends in every state: `line.snapshot.test.ts`.

describe('file.line', () => {
	const ConfigTxt = '[all]\narm_64bit=1\n';

	it('--check --diff: would-change with a patch, nothing written', async () => {
		const transport = answerFile(createFakeTransport(), ConfigTxt, '755 root root');
		const { ctx, events } = createTestContext({ transport, mode: { check: true, diff: true } });

		const added = expect.objectContaining({ lines: expect.arrayContaining(['+dtoverlay=disable-bt']) });

		expect(await file(ctx).line({ path: '/boot/firmware/config.txt', line: 'dtoverlay=disable-bt' }))
			.toMatchObject({ status: 'would-change', diff: { hunks: [added] } });
		expect(transport.scripts().some((script) => script.startsWith('cat >'))).toBe(false);
		expect(events.some((event) => event.type === 'step.finished' && event.diff !== undefined)).toBe(true);
	});
});

import { createFakeTransport, createTestContext } from 'taskop-core/testing';
import { describe, expect, it } from 'vitest';

import { answerFile } from '../file-state.fake.ts';
import { file } from '../file.operation.ts';

// What the method sends in every state: `block.snapshot.test.ts`.

describe('file.block', () => {
	const AuthorizedKeys = 'ssh-ed25519 AAAA manual\n';

	it('--check --diff: removing the block is would-change with a patch, nothing written', async () => {
		const content = `# BEGIN taskop: ci\nssh-ed25519 BBBB ci\n# END taskop: ci\n${AuthorizedKeys}`;
		const transport = answerFile(createFakeTransport(), content, '600 deploy deploy');
		const { ctx } = createTestContext({ transport, mode: { check: true, diff: true } });

		const removed = expect.objectContaining({ lines: expect.arrayContaining(['-# BEGIN taskop: ci', '-# END taskop: ci']) });

		expect(await file(ctx).block({ path: '/home/deploy/.ssh/authorized_keys', name: 'ci', state: 'absent' }))
			.toMatchObject({ status: 'would-change', diff: { hunks: [removed] } });
		expect(transport.scripts().some((script) => script.startsWith('cat >'))).toBe(false);
	});

	it('fails for a missing file and for a bad name before any command', async () => {
		const transport = createFakeTransport();
		const { ctx } = createTestContext({ transport });

		await expect(file(ctx).block({ path: '/etc/hosts', name: 'lan', content: 'x' }))
			.rejects.toMatchObject({ code: 'operations.file.not-found', details: { path: '/etc/hosts', operation: 'file.block' } });
		await expect(file(ctx).block({ path: '/etc/hosts', name: '', content: 'x' }))
			.rejects.toMatchObject({ code: 'operations.file.block-invalid-name', details: { name: '' } });
		expect(transport.scripts()).toHaveLength(1);
	});
});

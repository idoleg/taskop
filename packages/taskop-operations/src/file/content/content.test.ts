import { createFakeTransport, createTestContext } from 'taskop-core/testing';
import { fileState, readFile } from 'taskop-shell';
import { matches } from 'taskop-shell/testing';
import { describe, expect, it } from 'vitest';

import { fileStateOutput } from '../file-state.fake.ts';
import { file } from '../file.operation.ts';

// What the method sends in every state: `content.snapshot.test.ts`. Here — what a snapshot shows, but doesn't guard.

const SshdConfig = 'Port 2222\nPasswordAuthentication no\n';

describe('file.content', () => {
	it('the content goes through stdin, validate gets the temporary file that was written', async () => {
		const transport = createFakeTransport().on(matches(fileState), { stdout: fileStateOutput('old') });
		const { ctx } = createTestContext({ transport });
		const validated: string[] = [];

		const result = await file(ctx).content({
			path: '/etc/ssh/sshd_config',
			content: SshdConfig,
			mode: '0600',
			backup: true,
			validate: async (temporaryPath) => {
				validated.push(temporaryPath);
			},
		});

		const [, write] = transport.calls;

		expect(result).toMatchObject({ status: 'changed', changed: true });
		expect(write).toMatchObject({ kind: 'exec', input: SshdConfig });
		expect(validated).toHaveLength(1);
		expect(write.kind === 'exec' && write.script).toContain(`cat > ${validated[0]} `);
	});

	it('a failed validation removes the temporary file and keeps the original', async () => {
		const transport = createFakeTransport();
		const { ctx } = createTestContext({ transport });

		await expect(file(ctx).content({
			path: '/etc/ssh/sshd_config',
			content: 'broken',
			validate: async () => {
				throw new Error('sshd -t failed');
			},
		})).rejects.toThrow('sshd -t failed');

		const scripts = transport.scripts();

		expect(scripts.at(-1)).toMatch(/^rm -f -- \/etc\/ssh\/\.sshd_config\.taskop-\w+$/);
		expect(scripts.some((script) => script.includes('mv -f'))).toBe(false);
	});

	it('--diff: the step carries a structured patch against the current content', async () => {
		const transport = createFakeTransport()
			.on(matches(fileState), { stdout: fileStateOutput('Port 22\n') })
			.on(matches(readFile, '/etc/ssh/sshd_config'), { stdout: 'Port 22\n' });
		const { ctx, events } = createTestContext({ transport, mode: { check: true, diff: true } });

		const result = await file(ctx).content({ path: '/etc/ssh/sshd_config', content: 'Port 2222\n' });
		const finished = events.filter((event) => event.type === 'step.finished').at(-1);

		expect(result.diff?.hunks[0].lines).toEqual(['-Port 22', '+Port 2222']);
		expect(finished).toMatchObject({ name: 'file /etc/ssh/sshd_config', status: 'would-change', diff: result.diff });
	});

	it('a new file diffs against empty content without reading it', async () => {
		const transport = createFakeTransport();
		const { ctx } = createTestContext({ transport, mode: { check: true, diff: true } });

		const result = await file(ctx).content({ path: '/etc/new', content: 'line\n' });

		expect(result.diff?.hunks[0].lines).toEqual(['+line']);
		expect(transport.scripts()).toHaveLength(1);
	});
});

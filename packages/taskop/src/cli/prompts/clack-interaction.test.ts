import { CANCEL_SYMBOL, confirm, password, select, text } from '@clack/prompts';
import type { Interaction } from 'taskop-core/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { clackInteraction } from './clack-interaction.ts';
import { InteractionCancelledError } from './interaction-cancelled.error.ts';

vi.mock('@clack/prompts', async (importOriginal) => ({
	...await importOriginal<typeof import('@clack/prompts')>(),
	confirm: vi.fn(),
	password: vi.fn(),
	select: vi.fn(),
	text: vi.fn(),
}));

const request = { message: 'Run the dangerous task base:sshd on web1?', context: { hostName: 'web1', reason: 'May break ssh' } };

describe('clackInteraction', () => {
	beforeEach(() => {
		vi.mocked(confirm).mockReset();
		vi.mocked(password).mockReset();
		vi.mocked(select).mockReset();
		vi.mocked(text).mockReset();
	});

	it('asks with the reason under the question and returns the answer', async () => {
		vi.mocked(confirm).mockResolvedValue(true);
		vi.mocked(password).mockResolvedValue('secret');
		vi.mocked(select).mockResolvedValue('skip');

		const interaction = clackInteraction();

		expect(await interaction.confirm(request)).toBe(true);
		expect(await interaction.password(request)).toBe('secret');
		expect(await interaction.select({
			...request,
			options: [{ value: 'run', label: 'Run' }, { value: 'skip', label: 'Skip' }],
		})).toBe('skip');
		expect(vi.mocked(confirm).mock.calls[0][0].message).toContain('May break ssh');
	});

	it('a transient select erases its answered frame: as many rows up as clack moved down', async () => {
		const written: string[] = [];
		const write = vi.spyOn(process.stdout, 'write').mockImplementation((chunk: string | Uint8Array): boolean => {
			written.push(String(chunk));

			return true;
		});

		vi.mocked(select).mockImplementation(async ({ output }) => {
			// the active frame of 4 rows, then the submitted one of 3 rows drawn over it, then the newline of `close`
			output?.write('│\n◆  What to download\n│  ● etc/\n└\n');
			output?.write('\u001B[999D\u001B[4A');
			output?.write('\u001B[J│\n◇  What to download\n│  etc/');
			output?.write('\n');

			return Promise.resolve('directory:etc');
		});

		try {
			const answer = await clackInteraction().select({
				...request,
				transient: true,
				options: [{ value: 'directory:etc', label: 'etc/' }],
			});

			expect(answer).toBe('directory:etc');
			expect(written.slice(4).join('')).toBe('\u001B[1G\u001B[3A\u001B[0J');
		} finally {
			write.mockRestore();
		}
	});

	it('a select that is not transient draws to stdout as is and erases nothing', async () => {
		vi.mocked(select).mockResolvedValue('run');

		await clackInteraction().select({ ...request, options: [{ value: 'run', label: 'Run' }] });

		expect(vi.mocked(select).mock.calls[0][0].output).toBeUndefined();
	});

	it('text: an empty input reaches the validation as an empty string', async () => {
		vi.mocked(text).mockResolvedValue('billing_accounts');

		const validate = vi.fn((value: string): string | undefined => (value === '' ? 'Empty name' : undefined));

		expect(await clackInteraction().text({ ...request, placeholder: 'name', validate })).toBe('billing_accounts');

		const options = vi.mocked(text).mock.calls[0][0];

		expect(options.placeholder).toBe('name');
		expect(typeof options.validate === 'function' && options.validate(undefined)).toBe('Empty name');
	});

	it.each<[string, (interaction: Interaction) => Promise<unknown>]>([
		['confirm', async (interaction): Promise<unknown> => interaction.confirm(request)],
		['password', async (interaction): Promise<unknown> => interaction.password(request)],
		['select', async (interaction): Promise<unknown> => interaction.select({ ...request, options: [] })],
		['text', async (interaction): Promise<unknown> => interaction.text(request)],
	])('a cancelled %s aborts the run', async (_, ask) => {
		vi.mocked(confirm).mockResolvedValue(CANCEL_SYMBOL);
		vi.mocked(password).mockResolvedValue(CANCEL_SYMBOL);
		vi.mocked(select).mockResolvedValue(CANCEL_SYMBOL);
		vi.mocked(text).mockResolvedValue(CANCEL_SYMBOL);

		const onCancel = vi.fn();

		await expect(ask(clackInteraction({ onCancel }))).rejects.toThrow(InteractionCancelledError);
		expect(onCancel).toHaveBeenCalledTimes(1);
	});

	it('an open prompt closes when the signal of the request aborts: the reason of the signal, no onCancel', async () => {
		const controller = new AbortController();
		const onCancel = vi.fn();

		// like clack: an aborted signal closes the prompt with the cancel symbol
		vi.mocked(confirm).mockImplementation(async ({ signal }) => new Promise((resolve) => {
			signal?.addEventListener('abort', () => resolve(CANCEL_SYMBOL));
		}));

		const answer = clackInteraction({ onCancel }).confirm({ ...request, signal: controller.signal });

		controller.abort('stopped');

		await expect(answer).rejects.toBe('stopped');
		expect(onCancel).not.toHaveBeenCalled();
	});

	it('a prompt answered before the signal aborts is not touched by it later', async () => {
		const controller = new AbortController();
		let promptSignal: AbortSignal | undefined;

		vi.mocked(confirm).mockImplementation(async ({ signal }) => {
			promptSignal = signal;

			return Promise.resolve(true);
		});

		await expect(clackInteraction().confirm({ ...request, signal: controller.signal })).resolves.toBe(true);
		controller.abort();

		expect(promptSignal?.aborted).toBe(false);
	});

	it('values: every value on a line of its own under its label, without a prefix', async () => {
		const written: string[] = [];
		const write = vi.spyOn(process.stdout, 'write').mockImplementation((chunk: string | Uint8Array): boolean => {
			written.push(String(chunk));

			return true;
		});

		await clackInteraction().showValues({
			message: 'Key pair',
			values: [
				{ label: 'PRIVATE_KEY', value: 'private-value', secret: true },
				{ label: 'PUBLIC_KEY', value: 'public-value', secret: false },
			],
			context: {},
		});
		write.mockRestore();

		const lines = written.join('').split('\n');

		expect(lines[0]).toContain('Key pair');
		expect(lines[2]).toContain('PRIVATE_KEY');
		expect(lines[2]).toContain('secret');
		expect(lines[3]).toBe('private-value');
		expect(lines[5]).toContain('PUBLIC_KEY');
		expect(lines[6]).toBe('public-value');
	});
});

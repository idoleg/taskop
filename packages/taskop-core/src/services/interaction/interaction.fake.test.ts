import { describe, expect, it } from 'vitest';

import { scriptedInteraction } from './interaction.fake.ts';

const context = { reason: 'test' };
const stepOptions = [
	{ value: 'run', label: 'Run' },
	{ value: 'skip', label: 'Skip' },
] as const;

describe('scriptedInteraction', () => {
	it('answers requests in order and records them', async () => {
		const interaction = scriptedInteraction([
			{ kind: 'confirm', answer: true },
			{ kind: 'select', answer: 'skip' },
			{ kind: 'password', answer: 'token' },
			{ kind: 'text', answer: 'billing_accounts' },
		]);

		await expect(interaction.confirm({ message: 'Run?', context })).resolves.toBe(true);
		await expect(interaction.select({ message: 'Step', context, options: stepOptions })).resolves.toBe('skip');
		await expect(interaction.password({ message: 'Token', context })).resolves.toBe('token');
		await expect(interaction.text({ message: 'Database', context })).resolves.toBe('billing_accounts');
		expect(interaction.requests.map((request) => [request.kind, request.request.message])).toEqual([
			['confirm', 'Run?'],
			['select', 'Step'],
			['password', 'Token'],
			['text', 'Database'],
		]);
		expect(interaction.remainingAnswers()).toBe(0);
	});

	it('fails on a request of another kind', async () => {
		const interaction = scriptedInteraction([{ kind: 'confirm', answer: true }]);

		await expect(interaction.password({ message: 'Token', context }))
			.rejects.toThrow('scriptedInteraction: expected a confirm request, got password "Token"');
	});

	it('fails when the answers are over', async () => {
		await expect(scriptedInteraction([]).confirm({ message: 'Run?', context }))
			.rejects.toThrow('scriptedInteraction: no answer for the confirm request "Run?"');
	});

	it('fails when the selected answer is not among the options', async () => {
		const interaction = scriptedInteraction([{ kind: 'select', answer: 'abort-everything' }]);

		await expect(interaction.select({ message: 'Step', context, options: stepOptions }))
			.rejects.toThrow('scriptedInteraction: "abort-everything" is not an option of "Step"');
	});

	it('fails when the text answer does not pass the validation', async () => {
		const interaction = scriptedInteraction([{ kind: 'text', answer: '' }]);
		const validate = (value: string): string | undefined => (value === '' ? 'Empty name' : undefined);

		await expect(interaction.text({ message: 'Name', context, validate }))
			.rejects.toThrow('scriptedInteraction: the answer "" to "Name" failed the check: Empty name');
	});

	it('can pretend to be non-interactive', () => {
		expect(scriptedInteraction([], { isInteractive: false }).isInteractive).toBe(false);
	});
});

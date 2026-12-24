import { describe, expect, it } from 'vitest';

import { InteractionRequiredError } from './interaction-required-error.ts';
import { nonInteractive } from './non-interactive.ts';

const context = { hostName: 'web1', taskId: 'base:sshd', reason: 'May break the current ssh connection' };

describe('nonInteractive', () => {
	it('is not interactive', () => {
		expect(nonInteractive().isInteractive).toBe(false);
	});

	it('confirms everything with `yes`', async () => {
		await expect(nonInteractive({ yes: true }).confirm({ message: 'Run base:sshd?', context })).resolves.toBe(true);
	});

	it('fails a confirmation without `yes` and suggests the flag', async () => {
		const confirmation = nonInteractive().confirm({ message: 'Run base:sshd?', context });

		await expect(confirmation).rejects.toBeInstanceOf(InteractionRequiredError);
		await expect(confirmation).rejects.toMatchObject({
			code: 'core.interaction.required',
			details: {
				kind: 'confirm',
				message: 'Run base:sshd?',
				reason: 'May break the current ssh connection',
				hostName: 'web1',
				taskId: 'base:sshd',
				hint: { code: 'core.ask.confirm-hint', params: {} },
			},
		});
	});

	it('always fails select, password and text, even with `yes`', async () => {
		const interaction = nonInteractive({ yes: true });
		const select = interaction.select({
			message: 'What to do with base:sshd?',
			context,
			options: [{ value: 'run', label: 'Run' }, { value: 'skip', label: 'Skip' }],
		});
		const password = interaction.password({ message: 'Registry token', context: { reason: 'createPromptSecrets' } });
		const text = interaction.text({ message: 'Name of the new database', context });

		await expect(select).rejects.toMatchObject({ name: 'InteractionRequiredError', kind: 'select' });
		await expect(password).rejects.toMatchObject({ name: 'InteractionRequiredError', kind: 'password' });
		await expect(text).rejects.toMatchObject({ name: 'InteractionRequiredError', kind: 'text' });
	});

	it('uses the hint of the request', async () => {
		const password = nonInteractive().password({
			message: 'Registry token',
			context: { reason: 'createPromptSecrets' },
			nonInteractiveHint: 'Set the REGISTRY_TOKEN variable.',
		});

		await expect(password).rejects.toMatchObject({ details: { hint: 'Set the REGISTRY_TOKEN variable.' } });
	});
});

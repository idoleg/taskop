import { InteractionRequiredError, nonInteractive } from 'taskop-core';
import type { ShownValue } from 'taskop-core';
import { runTestTask, scriptedInteraction } from 'taskop-core/testing';
import type { ScriptedInteraction } from 'taskop-core/testing';
import { describe, expect, it } from 'vitest';

import { keysTask } from './keys.ts';

// What the terminal got: the values as they are, secret ones too.
const shownValues = (interaction: ScriptedInteraction): readonly ShownValue[] => {
	const request = interaction.requests[0]?.request;

	if (request === undefined || !('values' in request)) {
		return [];
	}

	return request.values;
};

describe('keys', () => {
	it('shows the private key and the password in the terminal, masked in the events', async () => {
		const interaction = scriptedInteraction([]);
		const { events } = await runTestTask(keysTask, { interaction, hostName: 'local' });
		const [publicKey, privateKey, password] = shownValues(interaction);

		expect(publicKey).toMatchObject({ label: 'PUBLIC_KEY', secret: false, value: expect.stringContaining('BEGIN PUBLIC KEY') });
		expect(privateKey).toMatchObject({ label: 'PRIVATE_KEY', secret: true, value: expect.stringContaining('BEGIN PRIVATE KEY') });
		expect(password).toMatchObject({ label: 'ADMIN_PASSWORD', secret: true });
		expect(events.find((event) => event.type === 'log.values')).toMatchObject({
			values: [
				{ label: 'PUBLIC_KEY', value: publicKey?.value },
				{ label: 'PRIVATE_KEY', value: '***' },
				{ label: 'ADMIN_PASSWORD', value: '***' },
			],
		});

		const serialized = JSON.stringify(events);

		expect(serialized).not.toContain(privateKey?.value);
		expect(serialized).not.toContain(password?.value);
	});

	it('generates new values on every run', async () => {
		const first = scriptedInteraction([]);
		const second = scriptedInteraction([]);

		await runTestTask(keysTask, { interaction: first });
		await runTestTask(keysTask, { interaction: second });

		expect(shownValues(first)[2]?.value).not.toBe(shownValues(second)[2]?.value);
	});

	it('without a terminal fails instead of printing secrets into a pipe or a file', async () => {
		await expect(runTestTask(keysTask, { interaction: nonInteractive() })).rejects.toBeInstanceOf(InteractionRequiredError);
	});
});

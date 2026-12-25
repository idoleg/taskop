import { InteractionRequiredError, nonInteractive } from 'taskop-core';
import { runTestTask, scriptedInteraction } from 'taskop-core/testing';
import { describe, expect, it } from 'vitest';

import { environmentTask } from './environment.ts';

describe('environment', () => {
	it('asks in a terminal and goes on with the answer', async () => {
		const interaction = scriptedInteraction([{ kind: 'select', answer: 'production' }]);
		const { events } = await runTestTask(environmentTask, { interaction });

		expect(interaction.requests).toMatchObject([{ kind: 'select', request: { message: 'Which environment?' } }]);
		expect(events.find((event) => event.type === 'log.table')).toMatchObject({
			rows: [{ setting: 'domain', value: 'app.example.com' }, { setting: 'replicas', value: 3 }],
		});
	});

	it('takes --var without asking, also without a terminal', async () => {
		const interaction = nonInteractive();
		const { events } = await runTestTask(environmentTask, { interaction, mode: { vars: { environment: 'staging' } } });

		expect(events.find((event) => event.type === 'log.table')).toMatchObject({
			rows: [{ setting: 'domain', value: 'staging.app.example.com' }, { setting: 'replicas', value: 1 }],
		});
	});

	it('without a terminal and a var, fails with the hint', async () => {
		await expect(runTestTask(environmentTask, { interaction: nonInteractive() })).rejects.toBeInstanceOf(InteractionRequiredError);
	});
});

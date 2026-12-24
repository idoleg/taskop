import { describe, expect, it } from 'vitest';

import type { RunEvent } from '../../run-model/index.ts';
import { createFakeClock } from '../clock/clock.fake.ts';
import { createEventBus } from '../events/index.ts';
import { createSecretMasker } from '../secret-masker.ts';

import { createInteractionQueue } from './interaction-queue.ts';
import { scriptedInteraction } from './interaction.fake.ts';
import type { Interaction } from './interaction.types.ts';
import { nonInteractive } from './non-interactive.ts';

interface QueueSetup {
	queue: Interaction;
	events: RunEvent[];
}

const setupQueue = (interaction: Interaction): QueueSetup => {
	const bus = createEventBus<RunEvent>({ runId: 'run-1', clock: createFakeClock(), masker: createSecretMasker() });
	const events: RunEvent[] = [];

	bus.subscribe((event) => events.push(event));

	return { queue: createInteractionQueue({ interaction, bus }), events };
};

// confirm() resolves only when the test calls the returned `answer` function
const createManualInteraction = (): { interaction: Interaction; answers: ((value: boolean) => void)[] } => {
	const answers: ((value: boolean) => void)[] = [];
	const interaction: Interaction = {
		isInteractive: true,
		confirm: async () => new Promise<boolean>((resolve) => answers.push(resolve)),
		select: async () => Promise.reject(new Error('not used')),
		multiselect: async () => Promise.reject(new Error('not used')),
		password: async () => Promise.reject(new Error('not used')),
		text: async () => Promise.reject(new Error('not used')),
		showValues: async () => Promise.reject(new Error('not used')),
	};

	return { interaction, answers };
};

const flush = async (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

const context = { hostName: 'web1', taskId: 'base:sshd', reason: 'dangerous' };

describe('createInteractionQueue', () => {
	it('emits requested before asking and resolved after the answer', async () => {
		const { queue, events } = setupQueue(scriptedInteraction([{ kind: 'confirm', answer: true }]));

		await expect(queue.confirm({ message: 'Run base:sshd?', context })).resolves.toBe(true);
		expect(events).toMatchObject([
			{
				type: 'interaction.requested',
				requestId: 1,
				kind: 'confirm',
				message: 'Run base:sshd?',
				reason: 'dangerous',
				hostName: 'web1',
				taskId: 'base:sshd',
			},
			{ type: 'interaction.resolved', requestId: 1 },
		]);
	});

	it('asks one request at a time', async () => {
		const { interaction, answers } = createManualInteraction();
		const { queue, events } = setupQueue(interaction);

		const first = queue.confirm({ message: 'web1?', context });
		const second = queue.confirm({ message: 'web2?', context: { ...context, hostName: 'web2' } });

		await flush();
		expect(answers).toHaveLength(1);
		expect(events.map((event) => event.type)).toEqual(['interaction.requested']);

		answers[0](true);
		await expect(first).resolves.toBe(true);
		await flush();
		expect(answers).toHaveLength(2);

		answers[1](false);
		await expect(second).resolves.toBe(false);
		expect(events.map((event) => [event.type, 'requestId' in event ? event.requestId : undefined])).toEqual([
			['interaction.requested', 1],
			['interaction.resolved', 1],
			['interaction.requested', 2],
			['interaction.resolved', 2],
		]);
	});

	it('resolves the request and keeps the queue going when the answer fails', async () => {
		const { queue, events } = setupQueue(nonInteractive());

		await expect(queue.confirm({ message: 'Run base:sshd?', context })).rejects
			.toMatchObject({ code: 'core.interaction.required' });
		await expect(queue.confirm({ message: 'Once more?', context })).rejects.toMatchObject({ code: 'core.interaction.required' });
		expect(events.map((event) => event.type)).toEqual([
			'interaction.requested',
			'interaction.resolved',
			'interaction.requested',
			'interaction.resolved',
		]);
	});

	it('does not put entered passwords into events', async () => {
		const { queue, events } = setupQueue(scriptedInteraction([{ kind: 'password', answer: 'super-secret-token' }]));

		await expect(queue.password({ message: 'Registry token', context: { reason: 'createPromptSecrets' } }))
			.resolves.toBe('super-secret-token');
		expect(JSON.stringify(events)).not.toContain('super-secret-token');
	});

	it('a request already aborted is not shown: it rejects with the reason of its signal', async () => {
		const { interaction, answers } = createManualInteraction();
		const { queue, events } = setupQueue(interaction);

		await expect(queue.confirm({ message: 'web1?', context, signal: AbortSignal.abort('stopped') })).rejects.toBe('stopped');
		expect(answers).toHaveLength(0);
		expect(events).toEqual([]);
	});

	it('a queued request whose signal aborted while it waited is dropped; the queue goes on', async () => {
		const { interaction, answers } = createManualInteraction();
		const { queue, events } = setupQueue(interaction);
		const controller = new AbortController();

		const first = queue.confirm({ message: 'web1?', context });
		const second = queue.confirm({ message: 'web2?', context: { ...context, hostName: 'web2' }, signal: controller.signal });
		const third = queue.confirm({ message: 'web3?', context: { ...context, hostName: 'web3' } });

		await flush();
		controller.abort('interrupted');
		answers[0](true);

		await expect(first).resolves.toBe(true);
		await expect(second).rejects.toBe('interrupted');
		await flush();
		answers[1](false);
		await expect(third).resolves.toBe(false);
		expect(answers).toHaveLength(2);
		expect(events.flatMap((event) => (event.type === 'interaction.requested' ? [event.hostName] : []))).toEqual(['web1', 'web3']);
	});

	it('keeps isInteractive of the wrapped interaction', () => {
		expect(setupQueue(nonInteractive()).queue.isInteractive).toBe(false);
		expect(setupQueue(scriptedInteraction([])).queue.isInteractive).toBe(true);
	});
});

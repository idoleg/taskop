import { describe, expect, it } from 'vitest';

import { createTestContext } from '../../runner/testing/context.fake.ts';
import { InteractionRequiredError, nonInteractive } from '../../services/index.ts';
import { scriptedInteraction } from '../../services/interaction/interaction.fake.ts';

import { log } from '../log/log.ts';

import { ask } from './ask.ts';

const tables = [
	{ value: 'public.users', label: 'public.users' },
	{ value: 'public.orders', label: 'public.orders' },
	{ value: 'public.logs', label: 'public.logs' },
];

describe('ask', () => {
	it('multiselect: asks through Interaction with the host and the task, keeps the order of the options', async () => {
		const interaction = scriptedInteraction([{ kind: 'multiselect', answer: ['public.logs', 'public.users'] }]);
		const { ctx, events } = createTestContext({ interaction, hostName: 'edge', name: 'postgres:backup' });

		const chosen = await ask(ctx).multiselect({ message: 'Which tables?', options: tables, required: true });

		expect(chosen).toEqual(['public.logs', 'public.users']);
		expect(interaction.requests).toMatchObject([{
			kind: 'multiselect',
			request: {
				message: 'Which tables?',
				required: true,
				context: { hostName: 'edge', taskId: 'postgres:backup' },
			},
		}]);
		expect(interaction.requests[0].request.context.reason).toBeUndefined();
		expect(events.map((event) => event.type)).toEqual(['interaction.requested', 'interaction.resolved']);
		expect(events[0]).toMatchObject({ kind: 'multiselect', hostName: 'edge', taskId: 'postgres:backup' });
	});

	it('select and confirm with an own reason', async () => {
		const interaction = scriptedInteraction([{ kind: 'select', answer: 'public.orders' }, { kind: 'confirm', answer: true }]);
		const { ctx } = createTestContext({ interaction });

		expect(await ask(ctx).select({ message: 'Which one?', options: tables })).toBe('public.orders');
		expect(await ask(ctx).confirm({ message: 'Sure?', reason: 'the dump is large' })).toBe(true);
		expect(interaction.requests[1].request.context.reason).toBe('the dump is large');
	});

	it('without a terminal: InteractionRequiredError with the hint of the task', async () => {
		const { ctx } = createTestContext({ interaction: nonInteractive() });

		const error = await ask(ctx)
			.multiselect({ message: 'Which tables?', options: tables, nonInteractiveHint: 'Pass `--var tables=a,b`.' })
			.catch((caught: unknown) => caught);

		expect(error).toBeInstanceOf(InteractionRequiredError);
		expect(error).toMatchObject({ details: { hint: 'Pass `--var tables=a,b`.' } });
	});

	it('password: the answer is masked in the events from then on', async () => {
		const interaction = scriptedInteraction([{ kind: 'password', answer: 'sudo-password' }]);
		const { ctx, events } = createTestContext({ interaction, hostName: 'edge' });

		const password = await ask(ctx).password({ message: 'sudo password for deploy' });

		log(ctx).info('entered: sudo-password');

		expect(password).toBe('sudo-password');
		expect(interaction.requests[0]).toMatchObject({ kind: 'password', request: { message: 'sudo password for deploy' } });
		expect(events.at(-1)).toMatchObject({ type: 'log', message: 'entered: ***' });
	});

	it('text: passes the placeholder and the validation through', async () => {
		const interaction = scriptedInteraction([{ kind: 'text', answer: 'billing_accounts_check' }]);
		const { ctx } = createTestContext({ interaction });
		const validate = (value: string): string | undefined => (value === '' ? 'Empty name' : undefined);

		const name = await ask(ctx).text({ message: 'Name of the new database', placeholder: 'billing_accounts', validate });

		expect(name).toBe('billing_accounts_check');
		expect(interaction.requests[0]).toMatchObject({ kind: 'text', request: { placeholder: 'billing_accounts', validate } });
	});

	it('isInteractive: whether there is a terminal to ask in', () => {
		expect(ask(createTestContext({ interaction: nonInteractive() }).ctx).isInteractive).toBe(false);
		expect(ask(createTestContext({ interaction: scriptedInteraction([]) }).ctx).isInteractive).toBe(true);
	});

	it('in a deferred action the reason is the action', async () => {
		const interaction = scriptedInteraction([{ kind: 'confirm', answer: false }]);
		const { ctx } = createTestContext({ kind: 'deferred', interaction, name: 'restart-ssh' });

		await ask(ctx).confirm({ message: 'Restart?' });

		expect(interaction.requests[0].request.context).toEqual({ hostName: 'test-host', reason: 'restart-ssh' });
	});
});

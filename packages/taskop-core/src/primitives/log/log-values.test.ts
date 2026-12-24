import { describe, expect, it } from 'vitest';

import { createTestContext } from '../../runner/testing/context.fake.ts';
import { InteractionRequiredError, nonInteractive } from '../../services/index.ts';
import { scriptedInteraction } from '../../services/interaction/interaction.fake.ts';

import { log } from './log.ts';

const PrivateKey = String.raw`-----BEGIN PRIVATE KEY-----\nMC4CAQAwBQYDK2VwBCIEIKey\n-----END PRIVATE KEY-----`;
const PublicKey = String.raw`-----BEGIN PUBLIC KEY-----\nMCowBQYDK2VwAyEAPublic\n-----END PUBLIC KEY-----`;
const pair = [
	{ label: 'PRIVATE_KEY', value: PrivateKey, secret: true },
	{ label: 'PUBLIC_KEY', value: PublicKey },
];

describe('log(ctx).values', () => {
	it('the terminal gets every value through Interaction, the events — the secret ones masked', async () => {
		const interaction = scriptedInteraction([]);
		const { ctx, events } = createTestContext({ interaction, hostName: 'local', name: ':keys' });

		await log(ctx).values('Key pair', pair);

		expect(interaction.requests).toEqual([{
			kind: 'values',
			request: {
				message: 'Key pair',
				values: [
					{ label: 'PRIVATE_KEY', value: PrivateKey, secret: true },
					{ label: 'PUBLIC_KEY', value: PublicKey, secret: false },
				],
				context: { hostName: 'local', taskId: ':keys' },
				signal: ctx.signal,
			},
		}]);
		expect(events.map((event) => event.type)).toEqual(['interaction.requested', 'interaction.resolved', 'log.values']);
		expect(events[0]).toMatchObject({ kind: 'values', message: 'Key pair' });
		expect(events[2]).toMatchObject({
			message: 'Key pair',
			values: [{ label: 'PRIVATE_KEY', value: '***', secret: true }, { label: 'PUBLIC_KEY', value: PublicKey }],
			inTerminal: true,
		});
		expect(JSON.stringify(events)).not.toContain('MC4CAQAwBQYDK2VwBCIEIKey');
	});

	it('a secret is masked in the events from then on', async () => {
		const { ctx, events } = createTestContext({ interaction: scriptedInteraction([]) });

		await log(ctx).values('Key pair', pair);
		log(ctx).info(`echo ${PrivateKey}`);

		expect(JSON.stringify(events.at(-1))).not.toContain('MC4CAQAwBQYDK2VwBCIEIKey');
	});

	it('without a terminal: a secret fails, nothing shown', async () => {
		const { ctx, events } = createTestContext({ interaction: nonInteractive() });

		await expect(log(ctx).values('Key pair', pair)).rejects.toBeInstanceOf(InteractionRequiredError);
		expect(JSON.stringify(events)).not.toContain('MC4CAQAwBQYDK2VwBCIEIKey');
	});

	it('without a terminal: plain values are shown by the event alone', async () => {
		const { ctx, events } = createTestContext({ interaction: nonInteractive() });

		await log(ctx).values('Public key', [{ label: 'PUBLIC_KEY', value: PublicKey }]);

		expect(events).toMatchObject([{ type: 'log.values', values: [{ value: PublicKey }], inTerminal: false }]);
	});
});

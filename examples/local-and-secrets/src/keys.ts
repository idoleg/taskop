import { generateKeyPairSync, randomBytes } from 'node:crypto';

import { defineTask, log } from 'taskop-core';

const PasswordBytes = 24;

export const keysTask = defineTask({
	name: 'keys',
	description: 'A new Ed25519 key pair and an admin password, shown once to copy',
	run: async (ctx) => {
		const { privateKey, publicKey } = generateKeyPairSync(
			'ed25519',
			{
				privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
				publicKeyEncoding: { type: 'spki', format: 'pem' },
			},
		);
		const password = randomBytes(PasswordBytes).toString('base64url');

		// `secret: true`: shown in the terminal, masked in the events and the run log
		await log(ctx).values(
			'Copy these now: taskop keeps them nowhere',
			[
				{ label: 'PUBLIC_KEY', value: publicKey.trim() },
				{ label: 'PRIVATE_KEY', value: privateKey.trim(), secret: true },
				{ label: 'ADMIN_PASSWORD', value: password, secret: true },
			],
		);
	},
});

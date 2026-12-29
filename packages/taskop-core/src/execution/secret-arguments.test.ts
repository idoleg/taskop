import type { RawShell } from 'taskop-shell';
import { rawShell, toScript } from 'taskop-shell';
import { describe, expect, expectTypeOf, it } from 'vitest';

import type { TaskContext } from '../context/index.ts';
import { local } from '../primitives/local/local.ts';
import { remote } from '../primitives/remote/remote.ts';
import { maskSecret } from '../primitives/secrets/index.ts';
import { createTestContext } from '../runner/testing/context.fake.ts';
import { createFakeTransport } from '../services/transport/transport.fake.ts';

import { unsafeSecretArg } from './command-values.ts';
import { SecretArgumentError } from './exec-errors.ts';
import type { SecretValue } from './secrets/index.ts';

// Only compiled, never called: every line is a check of the type of the template. `maybeSecret` is a parameter:
// a local variable would be narrowed to `string` by its assignment.
const templates = async (
	ctx: TaskContext,
	secret: SecretValue,
	maybeSecret: string | SecretValue,
	plain: string,
	shell: RawShell,
): Promise<void> => {
	const secrets: SecretValue[] = [secret];
	const mixed: (string | SecretValue)[] = [plain, secret];

	// @ts-expect-error a secret is not an argument
	await remote(ctx)`tool ${secret}`;
	// @ts-expect-error a value that may be a secret
	await remote(ctx)`tool ${maybeSecret}`;
	// @ts-expect-error an array of secrets
	await remote(ctx)`tool ${secrets}`;
	// @ts-expect-error an array that may hold a secret
	await remote(ctx)`tool ${mixed}`;

	// @ts-expect-error a secret is not an argument
	await local(ctx)`tool ${secret}`;
	// @ts-expect-error a value that may be a secret
	await local(ctx)`tool ${maybeSecret}`;
	// @ts-expect-error an array of secrets
	await local(ctx)`tool ${secrets}`;
	// @ts-expect-error an array that may hold a secret
	await local(ctx)`tool ${mixed}`;

	const shells: RawShell[] = [
		// @ts-expect-error a secret is not an argument
		rawShell`tool ${secret}`,
		// @ts-expect-error a value that may be a secret
		rawShell`tool ${maybeSecret}`,
		// @ts-expect-error an array of secrets
		rawShell`tool ${secrets}`,
		// @ts-expect-error an array that may hold a secret
		rawShell`tool ${mixed}`,
		rawShell`tool ${plain} ${1} ${shell} ${[plain, 'b']} ${unsafeSecretArg(secret)}`,
	];

	await remote(ctx)`tool ${plain} ${1} ${shell} ${[plain, 'b']} ${['a', 'b']} ${unsafeSecretArg(secret)} ${shells}`;
	await local(ctx)`tool ${plain} ${1} ${shell} ${[plain, 'b']} ${unsafeSecretArg(secret)}`;
};

describe('a secret in a command template', () => {
	it('is a compile error; a string, a number, RawShell, an array of strings and unsafeSecretArg compile', () => {
		expectTypeOf(templates).toBeFunction();
		// still a string wherever one is expected: `input`, `env`, `file.content`
		expectTypeOf<SecretValue>().toExtend<string>();
	});

	it('inside a ready RawShell is still an error at runtime', async () => {
		const transport = createFakeTransport();
		const { ctx } = createTestContext({ transport });
		const token = maskSecret(ctx, 'super-secret-token');

		// what the type can't see: the brand lost on the way, as a value from JSON
		const plainToken: string = token;
		const command = rawShell`tool --token ${plainToken}`;

		await expect(remote(ctx)`${command}`).rejects.toThrow(SecretArgumentError);
		await expect(remote(ctx)`${[rawShell`echo`, command]}`).rejects.toThrow(SecretArgumentError);
		expect(transport.calls).toEqual([]);
	});

	it('with a quote, split across code and values or in a nested script is still found', async () => {
		const transport = createFakeTransport();
		const { ctx } = createTestContext({ transport });
		const quoted = maskSecret(ctx, `it's-a-secret`) as string;
		const split = maskSecret(ctx, 'split-secret-token') as string;

		await expect(remote(ctx)`${rawShell`tool --token ${quoted}`}`).rejects.toThrow(SecretArgumentError);
		await expect(remote(ctx)`${rawShell`tool --token split-${'secret-token'}`}`).rejects.toThrow(SecretArgumentError);
		await expect(remote(ctx)`${rawShell`tool --token ${'split-secret'}${'-token'}`}`).rejects.toThrow(SecretArgumentError);
		await expect(remote(ctx)`sh -c ${toScript(rawShell`tool ${quoted} ${split}`)}`).rejects.toThrow(SecretArgumentError);
		expect(transport.calls).toEqual([]);
	});

	it('in the array form is rejected by its number', async () => {
		const transport = createFakeTransport();
		const { ctx } = createTestContext({ transport });
		const token = maskSecret(ctx, 'super-secret-token');

		// @ts-expect-error a secret is not an argument in the array form either
		await expect(remote(ctx)(['tool', '--token', token])).rejects.toMatchObject({ details: { position: 3 } });
		await expect(remote(ctx)(['tool', `--token=${token}`])).rejects.toThrow(SecretArgumentError);
		// @ts-expect-error neither is a list that holds one
		await expect(local(ctx)(['tool', ['--token', token]])).rejects.toThrow(SecretArgumentError);
		expect(transport.calls).toEqual([]);
	});

	it('unsafeSecretArg inside a RawShell and a secret in env pass', async () => {
		const transport = createFakeTransport();
		const { ctx } = createTestContext({ transport });
		const token = maskSecret(ctx, 'super-secret-token');

		await remote(ctx)`${rawShell`tool --token ${unsafeSecretArg(token)}`}`;
		await remote(ctx, { env: { TOKEN: token } })`tool`;

		expect(transport.texts()).toEqual(['tool --token super-secret-token', 'TOKEN=super-secret-token\nexport TOKEN\ntool']);
	});
});

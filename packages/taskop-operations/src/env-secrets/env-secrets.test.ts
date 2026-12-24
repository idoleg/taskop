import { log } from 'taskop-core';
import { createTestContext } from 'taskop-core/testing';
import { describe, expect, it } from 'vitest';

import { createEnvSecrets } from './env-secrets.operation.ts';

describe('createEnvSecrets', () => {
	it('reads declared variables as masked secrets', async () => {
		const secrets = createEnvSecrets({ name: 'env', env: { REGISTRY_TOKEN: 'glpat-secret-value' } });
		const token = secrets.key('REGISTRY_TOKEN');
		const fakeRun = createTestContext();

		const value = await token.read(fakeRun.ctx);

		log(fakeRun.ctx).info(`token ${value}`);

		expect(value).toBe('glpat-secret-value');
		expect(token.label).toBe('env:REGISTRY_TOKEN');
		expect(fakeRun.events).toMatchObject([{ type: 'log', message: 'token ***' }]);
	});

	it('the first read checks every declared variable at once', async () => {
		const secrets = createEnvSecrets({ name: 'env', env: { FIRST: 'first-value' } });
		const first = secrets.key('FIRST');

		secrets.key('SECOND');
		secrets.key('THIRD');

		await expect(first.read(createTestContext().ctx)).rejects.toMatchObject({
			code: 'operations.env-secrets.missing',
			details: { name: 'env', variables: ['SECOND', 'THIRD'] },
		});
	});

	it('treats an empty variable as missing', async () => {
		const secrets = createEnvSecrets({ name: 'env', env: { EMPTY: '' } });

		await expect(secrets.key('EMPTY').read(createTestContext().ctx)).rejects.toMatchObject({ details: { variables: ['EMPTY'] } });
	});

	it('loads once per run: values are cached', async () => {
		const env: Record<string, string> = { TOKEN: 'first-value' };
		const secrets = createEnvSecrets({ name: 'env', env });
		const token = secrets.key('TOKEN');
		const fakeRun = createTestContext();

		await token.read(fakeRun.ctx);
		env.TOKEN = 'changed-value';

		expect(await token.read(fakeRun.createContext('task', 'base:next'))).toBe('first-value');
		expect(await token.read(createTestContext().ctx)).toBe('changed-value');
	});

	it('is a preflight check that loads everything up front', async () => {
		const secrets = createEnvSecrets({ name: 'env', env: { TOKEN: 'token-value' } });

		secrets.key('TOKEN');
		secrets.key('MISSING');

		const runCtx = createTestContext().createContext('run');

		expect(secrets.name).toBe('env');
		await expect(secrets.run?.(runCtx)).rejects.toMatchObject({ details: { variables: ['MISSING'] } });
	});

	it('the preflight registers values for masking before any task', async () => {
		const secrets = createEnvSecrets({ name: 'env', env: { TOKEN: 'token-value' } });

		secrets.key('TOKEN');

		const fakeRun = createTestContext();

		await secrets.run?.(fakeRun.createContext('run'));
		log(fakeRun.ctx).info('token-value');

		expect(fakeRun.events).toMatchObject([{ type: 'log', message: '***' }]);
	});
});

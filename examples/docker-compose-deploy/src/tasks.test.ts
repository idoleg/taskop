import { runTestTask } from 'taskop-core/testing';
import type { FakeTransport } from 'taskop-core/testing';
import { composeEnvFile } from 'taskop-operations';
import { curlHttpStatus, dockerComposeUp, dockerLogin, fileWrite } from 'taskop-shell';
import { matches } from 'taskop-shell/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { appHost, imageOf } from './app-host.fake.ts';
import { composeFile } from './compose-file.ts';
import { filesTask, loginTask, upTask } from './tasks.ts';

const Password = 'registry-password-42';

const writtenContents = (transport: FakeTransport): (string | undefined)[] =>
	transport.calls.flatMap((call) => (call.kind === 'exec' && matches(fileWrite)(call.script) ? [call.input] : []));

const ran = (transport: FakeTransport, matcher: (script: string) => boolean): boolean =>
	transport.scripts().some((script) => matcher(script));

const upToDate = { running: '1.4.1', files: '1.4.1', loggedIn: true, healthy: true };

describe('login', () => {
	beforeEach(() => {
		vi.stubEnv('REGISTRY_PASSWORD', Password);
	});

	afterEach(() => {
		vi.unstubAllEnvs();
	});

	it('logs in with the password through stdin, masked everywhere', async () => {
		const transport = appHost({ ...upToDate, loggedIn: false });
		const { events } = await runTestTask(loginTask, { transport });
		const login = transport.calls.find((call) => call.kind === 'exec' && matches(dockerLogin)(call.script));
		// what the login check reads from stdin: the stored `auth` of docker's config.json
		const auth = Buffer.from(`deploy:${Password}`).toString('base64');

		expect(login).toMatchObject({ input: `deploy\n${Password}` });
		expect(transport.scripts().join('\n')).not.toContain(Password);
		expect(JSON.stringify(events)).not.toContain(Password);
		expect(JSON.stringify(events)).not.toContain(auth);
	});

	it('leaves stored credentials that are already these', async () => {
		const transport = appHost(upToDate);

		await runTestTask(loginTask, { transport });

		expect(ran(transport, matches(dockerLogin))).toBe(false);
	});
});

describe('files', () => {
	it('a new tag changes only compose.yml', async () => {
		const transport = appHost(upToDate);

		await runTestTask(filesTask, { transport, vars: { tag: '1.4.2' } });

		expect(writtenContents(transport)).toEqual([composeFile(imageOf('1.4.2'))]);
	});

	it('another log level changes only .env', async () => {
		const transport = appHost(upToDate);

		await runTestTask(filesTask, { transport, vars: { tag: '1.4.1', logLevel: 'debug' } });

		expect(writtenContents(transport)).toEqual([composeEnvFile({ APP_URL: 'https://app.example.com', LOG_LEVEL: 'debug' })]);
	});
});

describe('up', () => {
	it('runs no up when compose plans nothing, and still checks the health URL', async () => {
		const transport = appHost(upToDate);

		await runTestTask(upTask, { transport });

		expect(ran(transport, matches(dockerComposeUp, { projectDirectory: '/srv/app', pull: 'missing', waitSeconds: 120 }))).toBe(false);
		expect(ran(transport, matches(curlHttpStatus))).toBe(true);
	});

	it('logs the plan with its reasons and recreates the container for a new compose.yml', async () => {
		const transport = appHost({ ...upToDate, files: '1.4.2' });
		const { events } = await runTestTask(upTask, { transport });
		const rows = events.flatMap((event) => (event.type === 'log.table' ? event.rows : []));

		expect(ran(transport, matches(dockerComposeUp, { projectDirectory: '/srv/app', pull: 'missing', waitSeconds: 120 }))).toBe(true);
		expect(rows).toContainEqual(expect.objectContaining({
			action: { code: 'operations.docker.change-action', params: { action: 'recreate' } },
			name: 'app-web-1',
			reasons: { code: 'operations.docker.change-reasons', params: { reasons: expect.arrayContaining(['config']) } },
		}));
	});

	it('in check mode only plans', async () => {
		const transport = appHost({ ...upToDate, files: '1.4.2' });

		await runTestTask(upTask, { transport, mode: { check: true } });

		expect(ran(transport, matches(dockerComposeUp, { projectDirectory: '/srv/app', pull: 'missing', waitSeconds: 120 }))).toBe(false);
	});

	it('fails when the new container never gets healthy, before the health URL', async () => {
		const transport = appHost({ ...upToDate, files: '1.4.2', healthy: false });

		await expect(runTestTask(upTask, { transport })).rejects.toMatchObject({ code: 'core.command.failed' });
		expect(ran(transport, matches(curlHttpStatus))).toBe(false);
	});
});

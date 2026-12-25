import { createHash } from 'node:crypto';

import { createFakeTransport, runTestTask } from 'taskop-core/testing';
import type { FakeTransport } from 'taskop-core/testing';
import { fileState, fileWrite } from 'taskop-shell';
import { matches } from 'taskop-shell/testing';
import { describe, expect, it } from 'vitest';

import { appConfig } from './app-config.ts';
import { readSymlink } from './symlink-commands.ts';
import { configTask, releaseTask } from './tasks.ts';

// `/` as on a server: the paths in the tests are the real ones
const vars = { root: '/' };
const ExpectedConfig = appConfig({ domain: 'app.example.com', port: 8080 });

// What `fileState` prints for a file with this content (the format of its fixture `file/state.existing`).
const hostWithFile = (content: string): FakeTransport => {
	const sha256 = createHash('sha256').update(content).digest('hex');

	return createFakeTransport().on(matches(fileState), { stdout: `sha256=${sha256}\nmode=644\nowner=deploy\ngroup=deploy\n` });
};

const writtenContents = (transport: FakeTransport): (string | undefined)[] =>
	transport.calls.flatMap((call) => (call.kind === 'exec' && matches(fileWrite)(call.script) ? [call.input] : []));

describe('config', () => {
	it('writes a missing config and asks for a restart', async () => {
		const transport = createFakeTransport();
		const { deferredRequests } = await runTestTask(configTask, { transport, vars });

		expect(writtenContents(transport)).toEqual([ExpectedConfig]);
		expect(deferredRequests()).toMatchObject([{ action: { name: 'restart-app' }, payloads: ['/srv/app/tmp/restart.txt'] }]);
	});

	it('leaves a config that is already right: nothing written, no restart', async () => {
		const transport = hostWithFile(ExpectedConfig);
		const { deferredRequests } = await runTestTask(configTask, { transport, vars });

		expect(writtenContents(transport)).toEqual([]);
		expect(deferredRequests()).toEqual([]);
	});

	it('takes the port from its var', async () => {
		const transport = createFakeTransport();

		await runTestTask(configTask, { transport, vars: { root: '/', port: 9090 } });

		expect(writtenContents(transport)).toEqual([appConfig({ domain: 'app.example.com', port: 9090 })]);
	});

	it('check mode writes nothing and asks for no restart', async () => {
		const transport = hostWithFile('# edited by hand\n');
		const { deferredRequests } = await runTestTask(configTask, { transport, vars, mode: { check: true } });

		expect(writtenContents(transport)).toEqual([]);
		expect(deferredRequests()).toEqual([]);
	});
});

describe('release', () => {
	it('a new version: the files are uploaded, `current` moves, the app restarts', async () => {
		const transport = createFakeTransport().on(matches(readSymlink), { stdout: 'releases/1.0.0\n' });
		const { deferredRequests } = await runTestTask(releaseTask, { transport, vars: { root: '/', version: '1.1.0' } });

		expect(writtenContents(transport)).toContain('1.1.0\n');
		expect(transport.scripts()).toContain('ln -sfn -- releases/1.1.0 /srv/app/current');
		expect(deferredRequests()).toMatchObject([{ action: { name: 'restart-app' } }]);
	});
});

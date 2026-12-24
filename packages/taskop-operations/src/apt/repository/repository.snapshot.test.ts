import { snapshotSteps } from 'taskop-core/testing';
import { fileNotEmpty, fileState } from 'taskop-shell';
import { fixture, matches } from 'taskop-shell/testing';
import { describe, expect, it } from 'vitest';

import { fileStateOutput } from '../../file/file-state.fake.ts';

import { updatedHost } from '../apt-state.fake.ts';
import { apt } from '../apt.operation.ts';

import { renderSources } from './repository.utils.ts';

const noKey = { stdout: fixture('file/not-empty.missing'), exitCode: 1 };

describe('apt.repository', () => {
	const docker = {
		name: 'docker',
		keyUrl: 'https://download.docker.com/linux/debian/gpg',
		source: { uris: 'https://download.docker.com/linux/debian', suites: 'bookworm', components: 'stable', architectures: 'arm64' },
	};

	it('missing', async () => {
		const transport = updatedHost('fresh').on(matches(fileNotEmpty), noKey);
		const snapshot = await snapshotSteps(async (ctx) => apt(ctx).repository(docker), { transport });

		await expect(snapshot.text).toMatchFileSnapshot('__snapshots__/repository.missing.snap.txt');
	});

	it('matches', async () => {
		const transport = updatedHost('fresh').on(matches(fileState), { stdout: fileStateOutput(renderSources(docker)) });
		const snapshot = await snapshotSteps(async (ctx) => apt(ctx).repository(docker), { transport });

		await expect(snapshot.text).toMatchFileSnapshot('__snapshots__/repository.matches.snap.txt');
	});

	it('--check', async () => {
		const transport = updatedHost('fresh').on(matches(fileNotEmpty), noKey);
		const snapshot = await snapshotSteps(async (ctx) => apt(ctx).repository(docker), { transport, mode: { check: true } });

		await expect(snapshot.text).toMatchFileSnapshot('__snapshots__/repository.check.snap.txt');
	});
});

import { createFakeTransport, snapshotSteps } from 'taskop-core/testing';
import { dockerComposeDryRun, dockerComposeUp, dockerRegistryImages } from 'taskop-shell';
import { fixture, matches } from 'taskop-shell/testing';
import { describe, expect, it } from 'vitest';

import { answerComposeState, demoHost, DemoProject } from '../docker-state.fake.ts';
import { docker } from '../docker.operation.ts';

// `docker-compose/*` and `docker/registry-images.*` of /root/app: services with one-shot migrations
const App = { projectDirectory: '/root/app', envFiles: ['.env', 'tags.env'], pull: 'always' as const, wait: '5m' };

describe('docker.compose', () => {
	it('up to date', async () => {
		const snapshot = await snapshotSteps(
			async (ctx) => docker(ctx).compose(DemoProject),
			{ transport: demoHost('dry-run.up-to-date') },
		);

		await expect(snapshot.text).toMatchFileSnapshot('__snapshots__/compose.matches.snap.txt');
	});

	it('recreates', async () => {
		const snapshot = await snapshotSteps(async (ctx) => docker(ctx).compose(DemoProject), { transport: demoHost('dry-run.recreate') });

		await expect(snapshot.text).toMatchFileSnapshot('__snapshots__/compose.recreate.snap.txt');
	});

	it('--check', async () => {
		const snapshot = await snapshotSteps(
			async (ctx) => docker(ctx).compose(DemoProject),
			{ transport: demoHost('dry-run.recreate'), mode: { check: true } },
		);

		await expect(snapshot.text).toMatchFileSnapshot('__snapshots__/compose.check.snap.txt');
	});

	it('pull always: newer images in the registry', async () => {
		const transport = answerComposeState(
			createFakeTransport()
				// the dry run is without `--pull always`
				.on(
					matches(dockerComposeDryRun, { ...App, pull: undefined }),
					{ stderr: fixture('docker-compose/dry-run.one-shot-migrations') },
				)
				.on(matches(dockerRegistryImages, App), { stdout: fixture('docker/registry-images.current-and-outdated') }),
			App,
			{ configHashes: 'many-services', containers: 'many-services', imageIds: 'many-services' },
		).on(matches(dockerComposeUp, App), { stderr: fixture('docker-compose/up/recreated') });
		const snapshot = await snapshotSteps(async (ctx) => docker(ctx).compose(App), { transport, mode: { check: true } });

		await expect(snapshot.text).toMatchFileSnapshot('__snapshots__/compose.registry.snap.txt');
	});

	it('a failed dry run', async () => {
		const transport = createFakeTransport()
			.on(matches(dockerComposeDryRun, DemoProject), { exitCode: 1, stderr: fixture('docker-compose/dry-run.no-config') });
		const snapshot = await snapshotSteps(async (ctx) => docker(ctx).compose(DemoProject), { transport });

		await expect(snapshot.text).toMatchFileSnapshot('__snapshots__/compose.no-config.snap.txt');
	});
});

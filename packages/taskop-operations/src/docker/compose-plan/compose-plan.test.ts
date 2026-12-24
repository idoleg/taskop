import { createFakeTransport, createTestContext } from 'taskop-core/testing';
import type { FakeTransport } from 'taskop-core/testing';
import { dockerComposeConfigHashes, dockerComposeContainers, dockerComposeDryRun, dockerImageIds } from 'taskop-shell';
import type { RegistryImage } from 'taskop-shell';
import { fixture, matches } from 'taskop-shell/testing';
import { describe, expect, it } from 'vitest';

import { docker } from '../docker.operation.ts';

import type {
	ComposeChangeAction,
	ComposeChangeReason,
	ComposeContainerState,
	ComposeResourceKind,
	ComposeState,
} from './compose-plan.types.ts';
import { compareWithRegistry, plannedChangeRow, withReasons, withRegistry } from './compose-plan.utils.ts';
import type { PlannedChangeRow } from './compose-plan.utils.ts';

// a row of the plan table: the cells are codes, `reasons` only for a recreate
const row = (
	action: ComposeChangeAction,
	kind: ComposeResourceKind,
	name: string,
	reasons?: ComposeChangeReason[],
): PlannedChangeRow => ({
	action: { code: 'operations.docker.change-action', params: { action } },
	kind: { code: 'operations.docker.change-kind', params: { kind } },
	name,
	reasons: reasons === undefined ? '' : { code: 'operations.docker.change-reasons', params: { reasons } },
});

const container = (
	name: string,
	service: string,
	configHash: string,
	image: string,
	currentImage: string,
	reference = '',
): ComposeContainerState => ({ name, service, configHash, image, currentImage, reference });

const stateOf = (serviceHashes: Record<string, string>, containers: readonly ComposeContainerState[]): ComposeState => (
	{ serviceHashes: new Map(Object.entries(serviceHashes)), containers }
);

describe('compose plan', () => {
	it('registry: a newer image is pulled, its containers recreated, a migration only started is recreated too', () => {
		const images: RegistryImage[] = [
			{ image: 'registry.example.com/app/api:latest', registryDigest: 'sha256:new', pulledDigests: ['sha256:old'] },
			{ image: 'traefik:v3.7', registryDigest: 'sha256:same', pulledDigests: ['sha256:other', 'sha256:same'] },
			{ image: 'redis:8', registryDigest: '', pulledDigests: ['sha256:r'] },
		];
		const state = stateOf({}, [
			container('app-api-1', 'api', 'h', 'sha256:1', 'sha256:1', 'registry.example.com/app/api:latest'),
			container('app-api-migration-1', 'api-migration', 'h', 'sha256:1', 'sha256:1', 'registry.example.com/app/api:latest'),
			container('app-traefik-1', 'traefik', 'h', 'sha256:2', 'sha256:2', 'traefik:v3.7'),
		]);
		const comparison = compareWithRegistry(images);

		expect(comparison).toEqual({ newer: ['registry.example.com/app/api:latest'], unchecked: ['redis:8'] });
		expect(withRegistry([
			{ kind: 'container', name: 'app-api-migration-1', action: 'start', reasons: [] },
			{ kind: 'container', name: 'app-traefik-1', action: 'recreate', reasons: ['config'] },
		], state, comparison.newer).map(plannedChangeRow)).toEqual([
			row('pull', 'image', 'registry.example.com/app/api:latest'),
			row('recreate', 'container', 'app-api-migration-1', ['registry']),
			row('recreate', 'container', 'app-traefik-1', ['config']),
			row('recreate', 'container', 'app-api-1', ['registry']),
		]);
	});

	it('registry: an image the dry run already pulls is not listed twice, nothing newer changes nothing', () => {
		const planned = [{ kind: 'image' as const, name: 'api:2', action: 'pull' as const, reasons: [] }];

		expect(withRegistry(planned, undefined, ['api:2'])).toEqual(planned);
		expect(withRegistry([], undefined, [])).toEqual([]);
	});

	it('reasons: the image the tag points to now, the config hash of the service', () => {
		const state = stateOf({ api: 'new-hash', worker: 'same-hash' }, [
			container('app-api-1', 'api', 'old-hash', 'sha256:1', 'sha256:2'),
			container('app-worker-1', 'worker', 'same-hash', 'sha256:3', 'sha256:3'),
		]);
		const planned = withReasons([
			{ kind: 'container', name: 'app-api-1', action: 'recreate' },
			{ kind: 'container', name: 'app-worker-1', action: 'recreate' },
			{ kind: 'container', name: 'app-new-1', action: 'create' },
		], state);

		expect(planned.map(({ reasons }) => reasons)).toEqual([['image', 'config'], [], []]);
		expect(planned.map(plannedChangeRow)).toEqual([
			row('recreate', 'container', 'app-api-1', ['image', 'config']),
			row('recreate', 'container', 'app-worker-1', []),
			row('create', 'container', 'app-new-1'),
		]);
	});

	it('services: of the state, and of the name for a container not created yet — the longest service that fits', () => {
		const state = stateOf({ 'api': 'h1', 'app-api': 'h2' }, [container('app-api-1', 'api', 'h1', 'sha256:1', 'sha256:1', 'api:2')]);
		const planned = withReasons([
			{ kind: 'container', name: 'app-api-1', action: 'start' },
			{ kind: 'container', name: 'app-app-api-1', action: 'create' },
			{ kind: 'container', name: 'app-unknown-1', action: 'create' },
			{ kind: 'network', name: 'app_default', action: 'create' },
		], state);

		expect(planned.map(({ service }) => service)).toEqual(['api', 'app-api', undefined, undefined]);
		expect(withReasons([{ kind: 'container', name: 'app-api-1', action: 'start' }], undefined)[0]).not.toHaveProperty('service');
		expect(withRegistry([], state, ['api:2'])).toContainEqual(expect.objectContaining({ name: 'app-api-1', service: 'api' }));
	});
});

describe('docker.composePlan', () => {
	const Demo = { projectDirectory: '/srv/demo' };

	// `demo` after `up`, then `MODE` changed in its .env: api is recreated for its config.
	// The scripts of compose all begin with `cd <project>`: its commands are told apart by their arguments.
	const changedEnvHost = (): FakeTransport => createFakeTransport()
		.on(matches(dockerComposeDryRun, Demo), { stderr: ' Container demo-api-1 Recreate \n Container demo-api-1 Recreated \n' })
		.on(matches(dockerComposeConfigHashes, Demo), { stdout: fixture('docker-compose/config-hashes.changed-env') })
		.on(matches(dockerComposeContainers), { stdout: fixture('docker-compose/containers.two-services') })
		.on(matches(dockerImageIds), { stdout: fixture('docker/image-ids.present-and-missing') });

	it('the state of three commands gives the reasons', async () => {
		const { ctx } = createTestContext({ transport: changedEnvHost() });

		expect(await docker(ctx).composePlan(Demo)).toEqual([
			{ kind: 'container', name: 'demo-api-1', action: 'recreate', reasons: ['config'], service: 'api' },
		]);
	});

	it('the dry run is without --pull always, which would plan a recreate of every container, and without --wait', async () => {
		const transport = changedEnvHost();
		const { ctx } = createTestContext({ transport });

		await docker(ctx).composePlan({ ...Demo, pull: 'always', wait: '5m' });

		expect(transport.scripts()).toContain('cd /srv/demo && docker compose  --dry-run up -d --remove-orphans ');
	});

	it('fails when the dry run fails', async () => {
		const transport = createFakeTransport()
			.on(matches(dockerComposeDryRun, { projectDirectory: '/root/app' }), { exitCode: 1, stderr: 'boom\n' });
		const { ctx } = createTestContext({ transport });

		await expect(docker(ctx).composePlan({ projectDirectory: '/root/app' })).rejects.toMatchObject({
			code: 'operations.docker.compose-plan-failed',
			details: { projectDirectory: '/root/app', detail: expect.stringContaining('boom') },
		});
	});
});

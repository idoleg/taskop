import { createFakeTransport, createTestContext } from 'taskop-core/testing';
import type { FakeTransport } from 'taskop-core/testing';
import {
	dockerComposeConfigHashes,
	dockerComposeContainers,
	dockerComposeDryRun,
	dockerComposeUp,
	dockerImageIds,
	dockerRegistryImages,
} from 'taskop-shell';
import { matches } from 'taskop-shell/testing';
import { describe, expect, it } from 'vitest';

import { plannedChangeRow } from '../compose-plan/compose-plan.utils.ts';
import { docker } from '../docker.operation.ts';
import { composeUpArgs } from '../docker.utils.ts';

// Up to date and recreated: `compose.snapshot.test.ts`. Here — the plan table (an info log) and the registry.

const Project = { projectDirectory: '/root/app', files: ['compose.yml'], envFiles: ['.env', 'tags.env'] };

type ContainerFields = 'configHash' | 'currentImage' | 'image' | 'name' | 'reference' | 'service';

// One container of the project: what `dockerComposeContainers` and `dockerImageIds` print for it
const answerContainer = (
	transport: FakeTransport,
	{ name, service, configHash, image, currentImage, reference }: Record<ContainerFields, string>,
): FakeTransport => transport
	.on(matches(dockerComposeContainers), {
		stdout: `${JSON.stringify({ Name: `/${name}`, Image: image, Reference: reference, Service: service, ConfigHash: configHash })}\n`,
	})
	.on(matches(dockerImageIds), { stdout: `${reference}\t${currentImage}\n` });

describe('docker.compose', () => {
	const Recreated = ' Container app-vector-1  Recreate\n Container app-vector-1  Recreated\n Container app-vector-1  Started\n';

	it('--check logs what would be recreated and why, without `up`', async () => {
		const transport = answerContainer(
			createFakeTransport()
				.on(matches(dockerComposeDryRun, Project), { stderr: Recreated })
				.on(matches(dockerComposeConfigHashes, Project), { stdout: `vector ${'b'.repeat(64)}\n` }),
			{
				name: 'app-vector-1',
				service: 'vector',
				configHash: 'a'.repeat(64),
				image: 'sha256:old',
				currentImage: 'sha256:new',
				reference: 'vector:0.60',
			},
		);
		const { ctx, events } = createTestContext({ transport, mode: { check: true } });

		expect(await docker(ctx).compose(Project)).toMatchObject({
			status: 'would-change',
			planned: [{ kind: 'container', name: 'app-vector-1', action: 'recreate', reasons: ['image', 'config'] }],
		});
		expect(events).toContainEqual(expect.objectContaining({
			type: 'log.table',
			title: { code: 'operations.docker.compose-plan-title', params: { projectDirectory: '/root/app' } },
			rows: [plannedChangeRow({ kind: 'container', name: 'app-vector-1', action: 'recreate', reasons: ['image', 'config'] })],
		}));
		expect(transport.scripts().some((script) => script.includes(' up -d') && !script.includes('--dry-run'))).toBe(false);
		expect(events.filter((event) => event.type === 'command.started').every((event) => event.readOnly)).toBe(true);
	});

	describe('pull always: the registry compared by digests', () => {
		const Always = { ...Project, pull: 'always' as const };
		const Running = ' Container app-api-1  Running\n';
		const Api = 'registry.example.com/app/api';
		const dryRun = (transport: FakeTransport): FakeTransport => (
			transport.on(matches(dockerComposeDryRun, Project), { stderr: Running })
		);

		it('ok without `up` when the registry has what was pulled; the dry run is without --pull always', async () => {
			const transport = dryRun(createFakeTransport())
				.on(matches(dockerRegistryImages, Project), { stdout: `${Api}:latest\tsha256:a\t${Api}@sha256:a \n` });
			const { ctx } = createTestContext({ transport });

			expect(await docker(ctx).compose(Always)).toMatchObject({ status: 'ok', planned: [] });
			expect(transport.scripts()[0]).not.toContain('--pull');
			expect(transport.scripts()).toHaveLength(2);
		});

		it('a newer image: a pull and a recreate in the plan, then `up --pull always`', async () => {
			const transport = answerContainer(
				dryRun(createFakeTransport())
					.on(matches(dockerRegistryImages, Project), { stdout: `${Api}:latest\tsha256:new\t${Api}@sha256:old \n` })
					.on(matches(dockerComposeConfigHashes, Project), { stdout: 'api h\n' }),
				{
					name: 'app-api-1',
					service: 'api',
					configHash: 'h',
					image: 'sha256:1',
					currentImage: 'sha256:1',
					reference: `${Api}:latest`,
				},
			).on(matches(dockerComposeUp, Project), { stderr: ' Container app-api-1  Recreated\n' });
			const { ctx, events } = createTestContext({ transport });

			expect(await docker(ctx).compose(Always)).toMatchObject({
				status: 'changed',
				planned: [
					{ kind: 'image', name: `${Api}:latest`, action: 'pull', reasons: [] },
					{ kind: 'container', name: 'app-api-1', action: 'recreate', reasons: ['registry'] },
				],
			});
			expect(events).toContainEqual(expect.objectContaining({
				type: 'log.table',
				rows: expect.arrayContaining([
					plannedChangeRow({ kind: 'container', name: 'app-api-1', action: 'recreate', reasons: ['registry'] }),
				]),
			}));
			expect(transport.scripts().at(-1)).toBe(dockerComposeUp.build(composeUpArgs(Always)).text);
		});

		it('a registry that did not answer: a warning, and `up` runs', async () => {
			const transport = dryRun(createFakeTransport())
				.on(matches(dockerRegistryImages, Project), { stdout: `${Api}:latest\t\t${Api}@sha256:a \n` })
				.on(matches(dockerComposeUp, Project), { stderr: Running });
			const { ctx, events } = createTestContext({ transport });

			expect(await docker(ctx).compose(Always)).toMatchObject({ status: 'ok', planned: [] });
			expect(events).toContainEqual(expect.objectContaining({
				type: 'log',
				level: 'warn',
				message: { code: 'operations.docker.registry-unchecked', params: { images: [`${Api}:latest`] } },
			}));
			expect(transport.scripts().at(-1)).toBe(dockerComposeUp.build(composeUpArgs(Always)).text);
		});
	});

	it('a failed dry run is a warning, and the step is not ok', async () => {
		const transport = createFakeTransport()
			.on(matches(dockerComposeDryRun, Project), { exitCode: 1, stderr: 'no configuration file provided: not found\n' });
		const { ctx, events } = createTestContext({ transport, mode: { check: true } });

		expect(await docker(ctx).compose(Project)).toMatchObject({ status: 'would-change', planned: undefined });
		expect(events).toContainEqual(expect.objectContaining({
			type: 'log',
			level: 'warn',
			message: {
				code: 'operations.docker.dry-run-failed',
				params: { detail: expect.stringContaining('no configuration file provided') },
			},
		}));
	});
});

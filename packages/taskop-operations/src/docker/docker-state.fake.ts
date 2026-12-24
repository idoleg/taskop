import { createFakeTransport } from 'taskop-core/testing';
import type { FakeTransport } from 'taskop-core/testing';
import {
	dockerComposeConfigHashes,
	dockerComposeContainers,
	dockerComposeDryRun,
	dockerComposeUp,
	dockerImageIds,
} from 'taskop-shell';
import type { ComposeProject } from 'taskop-shell';
import { fixture, matches } from 'taskop-shell/testing';

// `docker-compose/*` of /srv/demo: the services api and worker
export const DemoProject = { projectDirectory: '/srv/demo', pull: 'never' as const };

export interface ComposeStateFixtures {
	// `docker-compose/config-hashes.<…>`
	readonly configHashes: string;
	// `docker-compose/containers.<…>`
	readonly containers: string;
	// `docker/image-ids.<…>`
	readonly imageIds: string;
}

// The state of a project the plan reads. The scripts of compose all begin with `cd <project>`, so they are told apart
// by their arguments.
export const answerComposeState = (
	transport: FakeTransport,
	project: ComposeProject,
	{ configHashes, containers, imageIds }: ComposeStateFixtures,
): FakeTransport => transport
	.on(matches(dockerComposeConfigHashes, project), { stdout: fixture(`docker-compose/config-hashes.${configHashes}`) })
	.on(matches(dockerComposeContainers), { stdout: fixture(`docker-compose/containers.${containers}`) })
	.on(matches(dockerImageIds), { stdout: fixture(`docker/image-ids.${imageIds}`) });

// The demo project whose dry run prints `docker-compose/<dryRun>`, its `.env` changed after `up`: `compose` and
// `composePlan` read it. Compose prints its progress to stderr.
const Demo = { projectDirectory: DemoProject.projectDirectory };

export const demoHost = (dryRun: string): FakeTransport => answerComposeState(
	createFakeTransport().on(matches(dockerComposeDryRun, Demo), { stderr: fixture(`docker-compose/${dryRun}`) }),
	DemoProject,
	{ configHashes: 'changed-env', containers: 'two-services', imageIds: 'present-and-missing' },
).on(matches(dockerComposeUp, Demo), { stderr: fixture('docker-compose/up/recreated') });

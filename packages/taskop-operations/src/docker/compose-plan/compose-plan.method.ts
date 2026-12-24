import { invoke, log } from 'taskop-core';
import type { ChangeContext } from 'taskop-core';
import {
	dockerComposeConfigHashes,
	dockerComposeContainers,
	dockerComposeDryRun,
	dockerImageIds,
	dockerRegistryImages,
} from 'taskop-shell';

import { OperationError } from '../../shared/index.ts';

import type { OperationsText } from '../../shared/index.ts';
import type { ComposeProject, ComposeUpOptions } from '../docker.types.ts';

import type { ComposePlannedChange, ComposeState } from './compose-plan.types.ts';
import { compareWithRegistry, withReasons, withRegistry } from './compose-plan.utils.ts';

export interface PlanAttempt {
	readonly planned?: ComposePlannedChange[];
	// images of `pull: 'always'` the registry didn't answer for: `up` may still bring a newer one
	readonly unchecked?: readonly string[];
	readonly error?: string;
}

const Quietly = { quiet: true };

// The config hashes of the services, the containers, and what the image reference of each points to now.
const readState = async (ctx: ChangeContext, project: ComposeProject): Promise<ComposeState> => {
	const serviceHashes = await invoke(ctx, dockerComposeConfigHashes, project, Quietly);
	const containers = await invoke(ctx, dockerComposeContainers, project, Quietly);
	const references = [...new Set(containers.map(({ reference }) => reference))];
	const imageIds = references.length > 0 ? await invoke(ctx, dockerImageIds, references, Quietly) : new Map<string, string | null>();

	return {
		serviceHashes,
		containers: containers.map(({ imageId, ...container }) => ({
			...container,
			image: imageId,
			currentImage: imageIds.get(container.reference) ?? '',
		})),
	};
};

// The state (reasons, services) is read only when a container changes or a newer image is in the registry.
export const planCompose = async (ctx: ChangeContext, options: ComposeUpOptions): Promise<PlanAttempt> => {
	const { projectDirectory, files, envFiles, services, pull } = options;
	// without `--pull always`: the dry run pulls nothing, takes every image for a new one and plans a recreate of every
	// container; the registry is compared by digests instead. Nothing is started, so there is nothing to wait for.
	const dryRunArgs = { projectDirectory, files, envFiles, services, pull: pull === 'always' ? undefined : pull };
	const dryRun = await invoke(ctx, dockerComposeDryRun, dryRunArgs, Quietly);

	if ('error' in dryRun) {
		return { error: dryRun.error };
	}

	const { newer, unchecked } = options.pull === 'always'
		? compareWithRegistry(await invoke(ctx, dockerRegistryImages, options, Quietly))
		: { newer: [], unchecked: [] };
	const state = dryRun.changes.some(({ kind }) => kind === 'container') || newer.length > 0
		? await readState(ctx, options)
		: undefined;

	if (unchecked.length > 0) {
		log(ctx).warn({ code: 'operations.docker.registry-unchecked', params: { images: unchecked } } satisfies OperationsText);
	}

	return { planned: withRegistry(withReasons(dryRun.changes, state), state, newer), unchecked };
};

export const dockerComposePlan = async (ctx: ChangeContext, options: ComposeUpOptions): Promise<ComposePlannedChange[]> => {
	const { planned, error } = await planCompose(ctx, options);

	if (!planned) {
		throw new OperationError(
			'operations.docker.compose-plan-failed',
			{ projectDirectory: options.projectDirectory, detail: error ?? '' },
		);
	}

	return planned;
};

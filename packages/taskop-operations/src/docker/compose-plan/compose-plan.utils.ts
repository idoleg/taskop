import type { DryRunChange, RegistryImage } from 'taskop-shell';

import type { OperationsText } from '../../shared/index.ts';

import type { ComposeChangeReason, ComposePlannedChange, ComposeState } from './compose-plan.types.ts';

const reasonsFor = (containerName: string, state: ComposeState): ComposeChangeReason[] => {
	const container = state.containers.find(({ name }) => name === containerName);

	if (!container) {
		return [];
	}

	const expectedHash = state.serviceHashes.get(container.service);
	const configChanged = expectedHash !== undefined && container.configHash !== '' && expectedHash !== container.configHash;
	const imageChanged = container.currentImage !== '' && container.currentImage !== container.image;

	return [
		...(imageChanged ? ['image' as const] : []),
		...(configChanged ? ['config' as const] : []),
	];
};

const serviceOf = (containerName: string, state: ComposeState): string | undefined =>
	state.containers.find(({ name }) => name === containerName)?.service
	?? [...state.serviceHashes.keys()]
		.filter((service) => containerName.replace(/-\d+$/, '').endsWith(`-${service}`))
		.sort((left, right) => right.length - left.length)[0];

const withService = (containerName: string, state: ComposeState | undefined): Pick<ComposePlannedChange, 'service'> => {
	const service = state ? serviceOf(containerName, state) : undefined;

	return service === undefined ? {} : { service };
};

export const withReasons = (changes: readonly DryRunChange[], state: ComposeState | undefined): ComposePlannedChange[] =>
	changes.map((change) => ({
		...change,
		reasons: change.action === 'recreate' && state ? reasonsFor(change.name, state) : [],
		...(change.kind === 'container' ? withService(change.name, state) : {}),
	}));

export interface RegistryComparison {
	// another image under the tag than the pulled one; an image not pulled yet too
	readonly newer: readonly string[];
	// the registry didn't answer
	readonly unchecked: readonly string[];
}

export const compareWithRegistry = (images: readonly RegistryImage[]): RegistryComparison => ({
	newer: images
		.filter(({ registryDigest, pulledDigests }) => registryDigest !== '' && !pulledDigests.includes(registryDigest))
		.map(({ image }) => image),
	unchecked: images
		.filter(({ registryDigest }) => registryDigest === '')
		.map(({ image }) => image),
});

// What `up --pull always` adds to the plan of the dry run: a pull of every newer image and a recreate of every
// container on it — a container the dry run only starts (a one-off migration) is recreated as well.
export const withRegistry = (
	planned: readonly ComposePlannedChange[],
	state: ComposeState | undefined,
	newer: readonly string[],
): ComposePlannedChange[] => {
	const outdated = new Set((state?.containers ?? [])
		.filter(({ reference }) => newer.includes(reference))
		.map(({ name }) => name));
	const pulls = newer
		.filter((image) => !planned.some(({ kind, name }) => kind === 'image' && name === image))
		.map((image): ComposePlannedChange => ({ kind: 'image', name: image, action: 'pull', reasons: [] }));
	const updated = planned.map((change): ComposePlannedChange => (
		change.kind === 'container' && outdated.has(change.name) && (change.action === 'recreate' || change.action === 'start')
			? { ...change, action: 'recreate', reasons: [...change.reasons, 'registry'] }
			: change
	));
	const recreated = [...outdated]
		.filter((containerName) => !planned.some(({ kind, name }) => kind === 'container' && name === containerName))
		.map((name): ComposePlannedChange => ({
			kind: 'container',
			name,
			action: 'recreate',
			reasons: ['registry'],
			...withService(name, state),
		}));

	return [...pulls, ...updated, ...recreated];
};

export const PlannedChangeColumns = [
	{ key: 'action', label: { code: 'operations.docker.column-action', params: {} } },
	{ key: 'kind', label: { code: 'operations.docker.column-kind', params: {} } },
	{ key: 'name', label: { code: 'operations.docker.column-name', params: {} } },
	{ key: 'reasons', label: { code: 'operations.docker.column-reasons', params: {} } },
] as const satisfies readonly { readonly key: string; readonly label: OperationsText }[];

export type PlannedChangeRow = Readonly<Record<(typeof PlannedChangeColumns)[number]['key'], OperationsText | string>>;

// `recreate | container | app-api-1 | image, config`, as codes; a reason only for `recreate`
export const plannedChangeRow = ({ kind, name, action, reasons }: ComposePlannedChange): PlannedChangeRow => ({
	action: { code: 'operations.docker.change-action', params: { action } },
	kind: { code: 'operations.docker.change-kind', params: { kind } },
	name,
	reasons: action === 'recreate' ? { code: 'operations.docker.change-reasons', params: { reasons } } : '',
});

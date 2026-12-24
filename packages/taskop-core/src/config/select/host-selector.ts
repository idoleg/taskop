import type { CoreIssue, HostsOwnerKind } from '../../shared/index.ts';
import { allHosts, isLocalHost } from '../built-in/index.ts';
import type { Group, Host, HostChoiceSelector, HostSelector, HostSelectorItem, TaskHosts } from '../define/index.ts';

export interface HostRegistry {
	readonly hosts: readonly Host[];
	readonly groups: readonly Group[];
}

export const isHostChoice = (hosts: TaskHosts): hosts is HostChoiceSelector => 'kind' in hosts && hosts.kind === 'choice';

// The hosts a task is allowed on: of `chooseFrom(…)` — the ones to choose from.
export const toHostSelector = (hosts: TaskHosts): HostSelector => (isHostChoice(hosts) ? hosts.hosts : hosts);

export const toSelectorItems = (selector: HostSelector): readonly HostSelectorItem[] => (
	'kind' in selector ? [selector] : selector
);

// `localHost` can't be in a group (`validateConfig`), so only the items themselves are looked at.
export const selectsLocalHost = (selector: TaskHosts | undefined): boolean => {
	if (selector === undefined) {
		return false;
	}

	return toSelectorItems(toHostSelector(selector)).some((item) => item.kind === 'host' && isLocalHost(item));
};

const isRegistered = (item: HostSelectorItem, registry: HostRegistry): boolean => {
	if (item.kind === 'host') {
		return registry.hosts.includes(item);
	}

	return item === allHosts || registry.groups.includes(item);
};

/** The items of the selector missing from the registry, in their order; `allHosts` is always registered. */
export const findUnregisteredItems = (selector: HostSelector | undefined, registry: HostRegistry): HostSelectorItem[] => {
	if (selector === undefined) {
		return [];
	}

	return toSelectorItems(selector).filter((item) => !isRegistered(item, registry));
};

// Who uses a selector: a task by its id, a module, flow, group or check by its name, a jump host by the host it serves.
export interface HostsOwner {
	readonly ownerKind: HostsOwnerKind;
	readonly owner: string;
}

/** Issues of `validateConfig` about the unregistered items of the selector of the owner. */
export const findUnregisteredReferences = (
	selector: HostSelector | undefined,
	{ ownerKind, owner }: HostsOwner,
	registry: HostRegistry,
): CoreIssue[] =>
	findUnregisteredItems(selector, registry)
		.map((item): CoreIssue => ({
			code: 'core.config.unregistered-host',
			params: { kind: item.kind, name: item.name, ownerKind, owner },
		}));

const collectHosts = (selector: HostSelector, registry: HostRegistry, collected: Set<Host>): void => {
	toSelectorItems(selector).forEach((item) => {
		if (item === allHosts) {
			registry.hosts
				.filter((host) => !isLocalHost(host))
				.forEach((host) => collected.add(host));
		} else if (item.kind === 'host') {
			collected.add(item);
		} else {
			collectHosts(item.hosts, registry, collected);
		}
	});
};

// Names come in registration order, so the plan doesn't depend on the order hosts are listed in tasks and groups.
export const resolveHostNames = (selector: HostSelector, registry: HostRegistry): string[] => {
	const collected = new Set<Host>();

	collectHosts(selector, registry, collected);

	return registry.hosts
		.filter((host) => collected.has(host))
		.map((host) => host.name);
};

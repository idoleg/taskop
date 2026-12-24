import { allHosts, AllHostsName, isLocalHost, localHost, LocalHostName } from '../../built-in/index.ts';
import { findUnregisteredReferences } from '../../select/index.ts';

import type { CoreIssue } from '../../../shared/index.ts';
import type { Config, Group, Host } from '../../define/index.ts';
import type { HostRegistry } from '../../select/index.ts';
import { validateDuration } from '../validate-duration.ts';
import { findDuplicates, validateName } from '../validate-name.ts';

const validateHostOrGroupName = (item: Group | Host): CoreIssue[] => {
	if (item.name === AllHostsName || item.name === LocalHostName) {
		return [{ code: 'core.config.reserved-name', params: { name: item.name, kind: item.kind } }];
	}

	return validateName(item.name, item.kind);
};

const validateHost = (host: Host, registry: HostRegistry): CoreIssue[] => {
	const connections = [host.connection, host.bootstrapConnection];
	const jumpHosts = connections
		.map((connection) => connection?.jumpHost)
		.filter((jumpHost) => jumpHost !== undefined);

	return [
		...validateHostOrGroupName(host),
		...findUnregisteredReferences(jumpHosts, { ownerKind: 'jump-host', owner: host.name }, registry),
		...connections.flatMap((connection) => validateDuration(connection?.connectTimeout, 'connectTimeout', host.name)),
	];
};

// Checked here and not in every selector: a selector of registered hosts is empty only through an empty group.
const validateGroup = (group: Group, registry: HostRegistry): CoreIssue[] => {
	const empty: CoreIssue[] = group.hosts.length === 0 ? [{ code: 'core.config.empty-group', params: { group: group.name } }] : [];

	return [
		...validateHostOrGroupName(group),
		...empty,
		...findUnregisteredReferences(group.hosts, { ownerKind: 'group', owner: group.name }, registry),
	];
};

export const validateHostsAndGroups = (config: Config, registry: HostRegistry): CoreIssue[] => {
	const issues: CoreIssue[] = [];

	if ((config.groups ?? []).includes(allHosts)) {
		issues.push({ code: 'core.config.all-hosts-in-groups', params: {} });
	}

	if (config.hosts.includes(localHost)) {
		issues.push({ code: 'core.config.local-host-in-hosts', params: {} });
	}

	return [
		...issues,
		...registry.groups
			.filter((group) => group.hosts.includes(localHost))
			.map((group): CoreIssue => ({ code: 'core.config.local-host-in-group', params: { group: group.name } })),
		...registry.hosts
			.filter((host) => !isLocalHost(host))
			.flatMap((host) => validateHost(host, registry)),
		...registry.groups.flatMap((group) => validateGroup(group, registry)),
		...findDuplicates([...registry.hosts, ...registry.groups].map((item) => item.name))
			.map((name): CoreIssue => ({ code: 'core.config.duplicate-host-name', params: { name } })),
	];
};

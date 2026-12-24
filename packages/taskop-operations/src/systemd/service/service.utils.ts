import type { SystemctlAction } from 'taskop-shell';

import type { ServiceStatus } from '../status/status.types.ts';

import type { DesiredServiceState } from './service.types.ts';

// `--now` only for a running unit: stopping a unit that isn't loaded (not installed on this host) fails.
const maskActions = (unit: string, status: Pick<ServiceStatus, 'active' | 'unitFileState'>): SystemctlAction[] => {
	if (status.unitFileState === 'masked') {
		return status.active ? [{ verb: 'stop', unit }] : [];
	}

	return [{ verb: 'mask', unit, now: status.active }];
};

const unmaskedActions = (
	unit: string,
	status: Pick<ServiceStatus, 'active' | 'enabled'>,
	desired: DesiredServiceState,
): SystemctlAction[] => [
	...(desired.enabled === true && !status.enabled ? [{ verb: 'enable', unit } as const] : []),
	...(desired.enabled === false && status.enabled ? [{ verb: 'disable', unit } as const] : []),
	...(desired.state === 'started' && !status.active ? [{ verb: 'start', unit } as const] : []),
	...(desired.state === 'stopped' && status.active ? [{ verb: 'stop', unit } as const] : []),
];

// Only the actions needed to reach the desired state; empty — nothing to do.
export const serviceActions = (
	unit: string,
	status: Pick<ServiceStatus, 'active' | 'enabled' | 'unitFileState'>,
	desired: DesiredServiceState,
): SystemctlAction[] => {
	if (desired.masked === true) {
		return maskActions(unit, status);
	}

	return [
		...(desired.masked === false && status.unitFileState === 'masked' ? [{ verb: 'unmask', unit } as const] : []),
		...unmaskedActions(unit, status, desired),
	];
};

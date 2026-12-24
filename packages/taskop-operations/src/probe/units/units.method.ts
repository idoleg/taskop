import { invoke } from 'taskop-core';
import type { HostContext } from 'taskop-core';
import { systemctlShow } from 'taskop-shell';

import { Quietly } from '../probe.steps.ts';

import type { UnitActivity } from './units.types.ts';

export const probeUnits = async (ctx: HostContext, names: readonly string[]): Promise<UnitActivity[]> => {
	if (names.length === 0) {
		return [];
	}

	const units = await invoke(ctx, systemctlShow, names, Quietly);

	return units.map(({ name, activeState }) => ({ name, active: activeState === 'active', activeState }));
};

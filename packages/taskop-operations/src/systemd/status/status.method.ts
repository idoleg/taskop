import { invoke } from 'taskop-core';
import type { ChangeContext } from 'taskop-core';
import { systemctlShow } from 'taskop-shell';

import type { ServiceStatus, SystemdReadOptions } from './status.types.ts';

export const systemdStatus = async (ctx: ChangeContext, name: string, options: SystemdReadOptions = {}): Promise<ServiceStatus> => {
	const [{ unitFileState, activeState }] = await invoke(ctx, systemctlShow, [name], options);

	return { enabled: unitFileState === 'enabled', active: activeState === 'active', unitFileState, activeState };
};

import { defineOperation } from 'taskop-core';

import { sysctlSet } from './set/set.method.ts';
import type { SysctlApi } from './sysctl.types.ts';

/** Kernel parameters of the host, kept in `/etc/sysctl.d`. */
export const sysctl = defineOperation((ctx): SysctlApi => ({
	set: async (options) => sysctlSet(ctx, options),
}));

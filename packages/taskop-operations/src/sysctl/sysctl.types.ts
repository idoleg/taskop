import type { StepResult } from 'taskop-core';

import type { SysctlSetOptions } from './set/set.types.ts';

export interface SysctlApi {
	/**
	 * A file of `/etc/sysctl.d` with these values, applied with `sysctl --system` when it changed. The whole file is
	 * ours: values left out of `values` disappear from it.
	 * @example
	 * await sysctl(ctx).set({ name: '90-overcommit', values: { 'vm.overcommit_memory': 1 }, comment: 'for redis' });
	 */
	set: (options: SysctlSetOptions) => Promise<StepResult>;
}

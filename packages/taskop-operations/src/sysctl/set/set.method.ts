import { invoke } from 'taskop-core';
import type { ChangeContext, StepResult } from 'taskop-core';
import { sysctlSystem } from 'taskop-shell';

import { file } from '../../file/index.ts';

import type { SysctlSetOptions } from './set.types.ts';
import { renderSysctlConfig, sysctlPath } from './set.utils.ts';

export const sysctlSet = async (ctx: ChangeContext, options: SysctlSetOptions): Promise<StepResult> => {
	const content = renderSysctlConfig(options);
	const result = await file(ctx).content({ path: sysctlPath(options.name), content, mode: '0644' });

	if (result.changed) {
		await invoke(ctx, sysctlSystem);
	}

	return result;
};

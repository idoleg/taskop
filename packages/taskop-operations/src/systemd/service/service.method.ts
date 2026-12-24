import { ensure, invoke } from 'taskop-core';
import type { ChangeContext, StepResult } from 'taskop-core';
import { systemctl } from 'taskop-shell';
import type { SystemctlAction } from 'taskop-shell';

import { systemdStatus } from '../status/status.method.ts';

import type { ServiceOptions } from './service.types.ts';
import { serviceActions } from './service.utils.ts';

export const systemdService = async (ctx: ChangeContext, { name, ...desired }: ServiceOptions): Promise<StepResult> => {
	let actions: SystemctlAction[] = [];

	return ensure(ctx, {
		name: `systemd ${name}`,
		check: async () => {
			actions = serviceActions(name, await systemdStatus(ctx, name, { quiet: true }), desired);

			return actions.length === 0;
		},
		apply: async () => {
			await invoke(ctx, systemctl, actions);
		},
	});
};

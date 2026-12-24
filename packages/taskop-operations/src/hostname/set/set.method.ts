import { ensure, invoke } from 'taskop-core';
import type { ChangeContext, StepResult } from 'taskop-core';
import { hostname, hostnamectlSetHostname } from 'taskop-shell';

import { OperationError } from '../../shared/index.ts';

// RFC 1123: letters, digits and inner hyphens, up to 63
const HostnamePattern = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/i;

export const hostnameSet = async (ctx: ChangeContext, name: string): Promise<StepResult> => {
	if (!HostnamePattern.test(name)) {
		throw new OperationError('operations.hostname.invalid-name', { name });
	}

	return ensure(ctx, {
		name: `hostname ${name}`,
		check: async () => {
			const { running, configured } = await invoke(ctx, hostname, undefined, { quiet: true });

			return running === name && configured === name;
		},
		apply: async () => {
			await invoke(ctx, hostnamectlSetHostname, name);
		},
	});
};

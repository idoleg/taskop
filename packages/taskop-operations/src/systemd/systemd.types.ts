import type { StepResult } from 'taskop-core';

import type { ServiceOptions } from './service/service.types.ts';
import type { ServiceStatus, SystemdReadOptions } from './status/status.types.ts';

export interface SystemdApi {
	/** Whether a unit is enabled and active; read-only, also in `--check`. An unknown unit is disabled and inactive. */
	status: (name: string, options?: SystemdReadOptions) => Promise<ServiceStatus>;
	/**
	 * A unit enabled or disabled, started or stopped, masked or not — only what is set is brought to the state, with
	 * the `systemctl` actions it needs in one command.
	 * @example
	 * await systemd(ctx).service({ name: 'docker', enabled: true, state: 'started' });
	 * await systemd(ctx).service({ name: 'bluetooth', masked: true });
	 */
	service: (options: ServiceOptions) => Promise<StepResult>;
	/** `systemctl restart`; always `changed`. */
	restart: (name: string) => Promise<StepResult>;
}

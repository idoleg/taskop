import { defineOperation } from 'taskop-core';

import { systemdRestart } from './restart/restart.method.ts';
import { systemdService } from './service/service.method.ts';
import { systemdStatus } from './status/status.method.ts';
import type { SystemdApi } from './systemd.types.ts';

/** Units of systemd on the host: their state, enabling, starting and masking, restarts. */
export const systemd = defineOperation((ctx): SystemdApi => ({
	status: async (name, options) => systemdStatus(ctx, name, options),
	service: async (options) => systemdService(ctx, options),
	restart: async (name) => systemdRestart(ctx, name),
}));

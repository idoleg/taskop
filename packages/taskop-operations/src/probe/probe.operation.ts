import { defineOperation } from 'taskop-core';
import type { HostContext } from 'taskop-core';

import { probeCertificate } from './certificate/certificate.method.ts';
import { probeDisk } from './disk/disk.method.ts';
import { probeFailedUnits } from './failed-units/failed-units.method.ts';
import { probeLoad } from './load/load.method.ts';
import { probePorts } from './ports/ports.method.ts';
import type { ProbeApi } from './probe.types.ts';
import { probeUnits } from './units/units.method.ts';
import { probeUptime } from './uptime/uptime.method.ts';

/** Read-only state of the host for health checks: ports, units, disk, uptime, load, certificates. */
export const probe = defineOperation((ctx: HostContext): ProbeApi => ({
	ports: async () => probePorts(ctx),
	units: async (names) => probeUnits(ctx, names),
	failedUnits: async () => probeFailedUnits(ctx),
	disk: async (path) => probeDisk(ctx, path),
	uptime: async () => probeUptime(ctx),
	load: async () => probeLoad(ctx),
	certificate: async (options) => probeCertificate(ctx, options),
}));

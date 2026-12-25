import type { CertificateOptions, CertificateState } from './certificate/certificate.types.ts';
import type { DiskUsage } from './disk/disk.types.ts';
import type { LoadState } from './load/load.types.ts';
import type { ListeningPort } from './ports/ports.types.ts';
import type { UnitActivity } from './units/units.types.ts';
import type { UptimeState } from './uptime/uptime.types.ts';

export interface ProbeApi {
	/** TCP ports in LISTEN (`ss -ltn`). */
	ports: () => Promise<ListeningPort[]>;
	/** Whether each unit is active, in the order of `names`; an unknown unit is `inactive`. */
	units: (names: readonly string[]) => Promise<UnitActivity[]>;
	/** Names of the units in the `failed` state. */
	failedUnits: () => Promise<string[]>;
	/**
	 * Total, used and free space of the filesystem containing a path, `/` by default.
	 * @example
	 * const { freePercent } = await probe(ctx).disk();
	 *
	 * if (freePercent < 10) {
	 * 	log(ctx).warn(`only ${freePercent}% of the disk is free`);
	 * }
	 */
	disk: (path?: string) => Promise<DiskUsage>;
	/** Seconds since the boot and the moment of the boot, from `/proc/uptime`. */
	uptime: () => Promise<UptimeState>;
	/** `/proc/loadavg` and `MemAvailable` of `/proc/meminfo`. */
	load: () => Promise<LoadState>;
	/**
	 * When the TLS certificate on a port expires; `undefined` — no TLS on the port (or no answer). Needs `openssl` on
	 * the host.
	 * @example
	 * const certificate = await probe(ctx).certificate({ port: 443, serverName: 'app.example.com' });
	 */
	certificate: (options: CertificateOptions) => Promise<CertificateState | undefined>;
}

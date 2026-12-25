import { allHosts, defineCheck, facts } from 'taskop-core';
import { probe } from 'taskop-operations';
import { Type } from 'typebox';

const SupportedSystems = ['debian', 'ubuntu'];

/** The system of every host, from its facts: the tasks call apt and systemd. */
export const systemCheck = defineCheck({
	name: 'system',
	hosts: allHosts,
	host: async (ctx) => {
		const { os } = await facts(ctx);

		if (!SupportedSystems.includes(os.id)) {
			throw new Error(`the host runs ${os.id} ${os.versionId}; the tasks expect Debian or Ubuntu`);
		}
	},
});

/** Free space on the disk of /srv: a host var raises or lowers the limit where a host needs it. */
export const diskSpaceCheck = defineCheck({
	name: 'disk-space',
	hosts: allHosts,
	vars: { minFreePercent: Type.Number({ minimum: 0, maximum: 100 }) },
	host: async (ctx, { minFreePercent }) => {
		const { freePercent } = await probe(ctx).disk('/srv');

		if (freePercent < minFreePercent) {
			throw new Error(`${freePercent}% of /srv is free, the plan needs ${minFreePercent}%`);
		}
	},
});

import { defineOperation } from 'taskop-core';

import type { HostnameApi } from './hostname.types.ts';
import { hostnameSet } from './set/set.method.ts';

/** The hostname of the host. */
export const hostname = defineOperation((ctx): HostnameApi => ({
	set: async (name) => hostnameSet(ctx, name),
}));

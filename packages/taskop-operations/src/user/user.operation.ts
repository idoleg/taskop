import { defineOperation } from 'taskop-core';

import { userEnsure } from './ensure/ensure.method.ts';
import type { UserApi } from './user.types.ts';

/** Users of the host: groups, shell and authorized ssh keys. */
export const user = defineOperation((ctx): UserApi => ({
	ensure: async (options) => userEnsure(ctx, options),
}));

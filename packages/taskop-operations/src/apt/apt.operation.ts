import { defineOperation } from 'taskop-core';

import type { AptApi } from './apt.types.ts';
import { aptPackages } from './packages/packages.method.ts';
import { aptRepository } from './repository/repository.method.ts';
import { aptUpdate } from './update/update.method.ts';
import { aptUpgrade } from './upgrade/upgrade.method.ts';

/** Packages and repositories of apt: Debian and Ubuntu hosts. */
export const apt = defineOperation((ctx): AptApi => ({
	packages: async (names) => aptPackages(ctx, names),
	update: async (options) => aptUpdate(ctx, options),
	upgrade: async (options) => aptUpgrade(ctx, options),
	repository: async (options) => aptRepository(ctx, options),
}));

import { defineOperation } from 'taskop-core';

import { ufwAllow } from './allow/allow.method.ts';
import { ufwDrift } from './drift/drift.method.ts';
import { ufwEnable } from './enable/enable.method.ts';
import { ufwIsActive } from './is-active/is-active.method.ts';
import { ufwRules } from './rules/rules.method.ts';
import type { UfwApi } from './ufw.types.ts';

/** Manages the host's ufw firewall: `allow` rules, default policies, enabling, drift checks. */
export const ufw = defineOperation((ctx): UfwApi => ({
	allow: async (options) => ufwAllow(ctx, options),
	rules: async (options) => ufwRules(ctx, options),
	enable: async () => ufwEnable(ctx),
	drift: async (options) => ufwDrift(ctx, options),
	isActive: async () => ufwIsActive(ctx),
}));

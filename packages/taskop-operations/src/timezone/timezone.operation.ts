import { defineOperation } from 'taskop-core';

import { timezoneSet } from './set/set.method.ts';
import type { TimezoneApi } from './timezone.types.ts';

/** Sets the host's time zone. */
export const timezone = defineOperation((ctx): TimezoneApi => ({
	set: async (name) => timezoneSet(ctx, name),
}));

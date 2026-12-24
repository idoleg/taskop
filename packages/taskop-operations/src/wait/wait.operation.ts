import { defineOperation } from 'taskop-core';

import { waitHttp } from './http/http.method.ts';
import { waitPort } from './port/port.method.ts';
import { waitUntil } from './until/until.method.ts';
import type { WaitApi } from './wait.types.ts';

/** Waiting on the host: for a port, a URL, or any condition. */
export const wait = defineOperation((ctx): WaitApi => ({
	until: async (condition, options) => waitUntil(ctx, condition, options),
	port: async (options) => waitPort(ctx, options),
	http: async (options) => waitHttp(ctx, options),
}));

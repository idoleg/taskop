import { missingPrograms } from 'taskop-shell';

import { assertContextActive, assertHostContext } from '../../context/index.ts';

import type { HostContext } from '../../context/index.ts';
import { definePrimitive } from '../define-primitive.ts';
import { findMissing, invoke, MissingProgramsError } from '../invoke/index.ts';

import type { ProgramsApi } from './programs.types.ts';

/**
 * Which programs a host has. Read-only, so it also works in preflight and in `--check`;
 * the answer is cached for the host for the whole run, one command for every name not checked yet.
 */
export const programs = definePrimitive((ctx: HostContext, services): ProgramsApi => {
	assertHostContext(ctx, 'programs');

	const check = async (names: readonly string[]): Promise<string[]> => {
		assertContextActive(ctx);

		return findMissing(services.hostMemo, names, async (unknown) => invoke(ctx, missingPrograms, unknown));
	};

	return {
		has: async (name) => (await check([name])).length === 0,
		require: async (names, { by }): Promise<void> => {
			const missing = await check(names);

			if (missing.length > 0) {
				throw new MissingProgramsError(missing, ctx.host.name, by);
			}
		},
	};
});

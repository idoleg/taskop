import { ensure, invoke } from 'taskop-core';
import type { ChangeContext, StepResult } from 'taskop-core';
import { directoryEnsure, directoryState } from 'taskop-shell';

import { OperationError } from '../../shared/index.ts';

import { modeMatches, ownerMatches } from '../file.utils.ts';

import type { FileDirectoryOptions } from './directory.types.ts';

export const fileDirectory = async (ctx: ChangeContext, { path, mode, owner }: FileDirectoryOptions): Promise<StepResult> =>
	ensure(ctx, {
		name: `directory ${path}`,
		check: async () => {
			const state = await invoke(ctx, directoryState, path, { quiet: true });

			if (state && !state.isDirectory) {
				throw new OperationError('operations.file.not-directory', { path });
			}

			return state !== null && modeMatches(mode, state.mode) && ownerMatches(owner, state);
		},
		apply: async () => {
			await invoke(ctx, directoryEnsure, { path, mode, owner });
		},
	});

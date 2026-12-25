import { structuredPatch } from 'diff';
import { defineOperation, ensure, invoke } from 'taskop-core';
import type { StepResult } from 'taskop-core';
import { pathExists } from 'taskop-shell';

import { pointSymlink, readSymlink } from './symlink-commands.ts';
import type { SymlinkApi } from './symlink.types.ts';

const asLines = (target: string | null): string => (target === null ? '' : `${target}\n`);

/** Symlinks of the host, such as `current` pointing at the live release. Throws when a file or a directory is in the way. */
export const symlink = defineOperation((ctx): SymlinkApi => ({
	points: async ({ path, target }): Promise<StepResult> => {
		let current: string | null = null;

		return ensure(ctx, {
			name: `symlink ${path} → ${target}`,
			check: async () => {
				current = await invoke(ctx, readSymlink, path);

				// `ln -sfn` would put the link inside a directory and report a change on every run
				if (current === null && await invoke(ctx, pathExists, path)) {
					throw new Error(`${path} exists and is not a symlink: move it away first`);
				}

				return current === target;
			},
			diff: async () => Promise.resolve(structuredPatch(path, path, asLines(current), asLines(target))),
			apply: async () => {
				await invoke(ctx, pointSymlink, { path, target });
			},
		});
	},
}));

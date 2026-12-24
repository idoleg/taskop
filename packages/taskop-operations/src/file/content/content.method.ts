import { randomBytes } from 'node:crypto';

import { ensure, invoke } from 'taskop-core';
import type { ChangeContext, StepResult } from 'taskop-core';
import { fileRemove, fileReplace, fileState, fileWrite, readFile } from 'taskop-shell';
import type { FileState } from 'taskop-shell';

import { backupPathFor, createContentPatch, modeMatches, ownerMatches, sha256, temporaryPathFor } from '../file.utils.ts';

import type { FileContentOptions } from './content.types.ts';

const Quietly = { quiet: true };

// Atomic replacement: temporary file → validate → mv; on any failure the original stays as it was.
const writeFile = async (ctx: ChangeContext, { path, content, mode, owner, validate, backup }: FileContentOptions): Promise<void> => {
	const temporaryPath = temporaryPathFor(path, randomBytes(4).toString('hex'));

	try {
		await invoke(ctx, fileWrite, { path: temporaryPath, mode, owner }, { input: content, quiet: true });
		await validate?.(temporaryPath);
		await invoke(
			ctx,
			fileReplace,
			{
				source: temporaryPath,
				target: path,
				backup: backup ? backupPathFor(path, new Date()) : undefined,
			},
			Quietly,
		);
	} catch (error) {
		await invoke(ctx, fileRemove, temporaryPath, { ignoreErrors: true, quiet: true });

		throw error;
	}
};

// sha256 of the remote file against the new content, plus mode and owner when they are given.
export const fileContent = async (ctx: ChangeContext, options: FileContentOptions): Promise<StepResult> => {
	// read before the step: its name already tells a new file from a changed one
	const current: FileState | null = await invoke(ctx, fileState, options.path, Quietly);
	const matches = current !== null
		&& current.sha256 === sha256(options.content)
		&& modeMatches(options.mode, current.mode)
		&& ownerMatches(options.owner, current);

	return ensure(ctx, {
		name: `${current === null ? 'new file' : 'file'} ${options.path}`,
		check: async () => Promise.resolve(matches),
		diff: async () => {
			const previous = current ? await invoke(ctx, readFile, options.path, Quietly) : null;

			return createContentPatch(options.path, previous ?? '', options.content);
		},
		apply: async () =>
			writeFile(ctx, options),
	});
};

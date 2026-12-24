import { ensure, invoke } from 'taskop-core';
import type { ChangeContext, StepResult } from 'taskop-core';
import { fileState, readFile } from 'taskop-shell';
import type { FileState } from 'taskop-shell';

import { OperationError } from '../shared/index.ts';
import type { FileEditOperation } from '../shared/index.ts';

import { fileContent } from './content/content.method.ts';
import { createContentPatch } from './file.utils.ts';

interface CurrentFile {
	readonly state: FileState;
	readonly content: string;
}

export interface FileEditOptions {
	readonly path: string;
	// step name
	readonly name: string;
	// for the error about a missing file
	readonly operation: FileEditOperation;
	// the content as it should be; the same string when nothing has to change
	readonly edit: (content: string) => string;
}

const readCurrent = async (ctx: ChangeContext, filePath: string, operation: FileEditOperation): Promise<CurrentFile> => {
	const state = await invoke(ctx, fileState, filePath, { quiet: true });

	if (!state) {
		throw new OperationError('operations.file.not-found', { path: filePath, operation });
	}

	const content = await invoke(ctx, readFile, filePath, { quiet: true });

	return { state, content: content ?? '' };
};

// An edit of a file that is not entirely ours: the new content is written with `file.content`,
// keeping the mode and the owner of the file.
export const fileEdit = async (ctx: ChangeContext, { path, name, operation, edit }: FileEditOptions): Promise<StepResult> => {
	let current: CurrentFile | undefined;
	let updated = '';

	return ensure(ctx, {
		name,
		check: async () => {
			current = await readCurrent(ctx, path, operation);
			updated = edit(current.content);

			return updated === current.content;
		},
		diff: async () =>
			Promise.resolve(createContentPatch(path, current?.content ?? '', updated)),
		apply: async () => {
			const { mode, owner, group } = current?.state ?? {};

			await fileContent(ctx, { path, content: updated, mode, owner: owner && group ? `${owner}:${group}` : undefined });
		},
	});
};

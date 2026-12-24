import type { ChangeContext, StepResult } from 'taskop-core';

import { fileEdit } from '../file.steps.ts';

import type { FileBlockOptions } from './block.types.ts';
import { applyBlock, blockMarkers } from './block.utils.ts';

export const fileBlock = async (ctx: ChangeContext, options: FileBlockOptions): Promise<StepResult> => {
	// fails on a bad name before any command
	blockMarkers(options.name, options.comment);

	return fileEdit(ctx, {
		path: options.path,
		name: `block ${options.path}${options.state === 'absent' ? ' absent' : ''}: ${options.name}`,
		operation: 'file.block',
		edit: (content) => applyBlock(content, options),
	});
};

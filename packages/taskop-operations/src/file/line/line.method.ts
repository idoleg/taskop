import type { ChangeContext, StepResult } from 'taskop-core';

import { fileEdit } from '../file.steps.ts';

import type { FileLineOptions } from './line.types.ts';
import { applyLine } from './line.utils.ts';

export const fileLine = async (ctx: ChangeContext, { path, ...options }: FileLineOptions): Promise<StepResult> =>
	fileEdit(ctx, {
		path,
		name: `line ${path}${options.state === 'absent' ? ' absent' : ''}: ${options.line}`,
		operation: 'file.line',
		edit: (content) => applyLine(content, options),
	});

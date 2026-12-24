import { OperationError } from '../../shared/index.ts';

import { joinLines, splitLines } from '../file.utils.ts';

import type { FileBlockOptions } from './block.types.ts';

interface BlockMarkers {
	readonly begin: string;
	readonly end: string;
}

export const blockMarkers = (name: string, comment = '#'): BlockMarkers => {
	if (name.trim() === '' || /[\r\n]/.test(name)) {
		throw new OperationError('operations.file.block-invalid-name', { name });
	}

	if (comment.trim() === '' || /[\r\n]/.test(comment)) {
		throw new OperationError('operations.file.block-invalid-comment', { comment });
	}

	return { begin: `${comment} BEGIN taskop: ${name}`, end: `${comment} END taskop: ${name}` };
};

// Indices of the marker lines; trailing whitespace is ignored, as editors may add it.
const findBlock = (lines: readonly string[], { begin, end }: BlockMarkers, filePath: string): [number, number] | undefined => {
	const beginIndex = lines.findIndex((line) => line.trimEnd() === begin);
	const endIndex = lines.findIndex((line, index) => index > beginIndex && line.trimEnd() === end);

	if (beginIndex === -1) {
		if (lines.some((line) => line.trimEnd() === end)) {
			throw new OperationError('operations.file.block-end-without-begin', { path: filePath, begin, end });
		}

		return undefined;
	}

	if (endIndex === -1) {
		throw new OperationError('operations.file.block-begin-without-end', { path: filePath, begin, end });
	}

	return [beginIndex, endIndex];
};

// The content as it should be; the same string when nothing has to change, so the caller can compare.
export const applyBlock = (
	content: string,
	{ path, name, content: blockContent = '', comment, state = 'present' }: FileBlockOptions,
): string => {
	const markers = blockMarkers(name, comment);
	const blockLines = splitLines(blockContent);

	if (state === 'present' && blockLines.some((line) => line.trimEnd() === markers.begin || line.trimEnd() === markers.end)) {
		throw new OperationError('operations.file.block-content-markers', { name });
	}

	const lines = splitLines(content);
	const found = findBlock(lines, markers, path);
	const block = [markers.begin, ...blockLines, markers.end];

	if (!found) {
		return state === 'absent' ? content : joinLines([...lines, ...block]);
	}

	const [beginIndex, endIndex] = found;
	const replacement = state === 'absent' ? [] : block;
	const current = lines.slice(beginIndex, endIndex + 1);

	if (current.length === replacement.length && current.every((line, index) => line === replacement[index])) {
		return content;
	}

	return joinLines([...lines.slice(0, beginIndex), ...replacement, ...lines.slice(endIndex + 1)]);
};

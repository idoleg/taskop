import { createHash } from 'node:crypto';
import path from 'node:path';

import { structuredPatch } from 'diff';
import type { StructuredPatch } from 'diff';

export const sha256 = (content: Buffer | string): string => createHash('sha256').update(content).digest('hex');

export const modeMatches = (desired: string | undefined, actual: string): boolean => (
	desired === undefined || Number.parseInt(desired, 8) === Number.parseInt(actual, 8)
);

// 'root' compares only the user, 'root:root' — the user and the group.
export const ownerMatches = (desired: string | undefined, actual: { owner: string; group: string }): boolean => {
	if (desired === undefined) {
		return true;
	}

	const [owner, group] = desired.split(':');

	return owner === actual.owner && (group === undefined || group === actual.group);
};

// Next to the target, so the final `mv` stays on the same filesystem and is atomic.
export const temporaryPathFor = (filePath: string, suffix: string): string => (
	path.posix.join(path.posix.dirname(filePath), `.${path.posix.basename(filePath)}.taskop-${suffix}`)
);

export const backupPathFor = (filePath: string, date: Date): string => (
	`${filePath}.${date.toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15)}.bak`
);

// The trailing newline does not make an empty last line.
export const splitLines = (content: string): string[] => {
	if (content === '') {
		return [];
	}

	return (content.endsWith('\n') ? content.slice(0, -1) : content).split('\n');
};

export const joinLines = (lines: readonly string[]): string => (lines.length === 0 ? '' : `${lines.join('\n')}\n`);

const isText = (content: Buffer | string): boolean => !(typeof content === 'string' ? content : content.toString('utf8')).includes('\0');

// `undefined` for binary files and for identical contents (e.g. only the mode differs).
export const createContentPatch = (filePath: string, before: string, after: Buffer | string): StructuredPatch | undefined => {
	const text = typeof after === 'string' ? after : after.toString('utf8');

	if (!isText(before) || !isText(after) || before === text) {
		return undefined;
	}

	return structuredPatch(filePath, filePath, before, text);
};

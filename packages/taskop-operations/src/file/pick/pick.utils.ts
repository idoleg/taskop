import path from 'node:path';

import { formatBytes } from 'taskop-core';
import type { AskSelectOptions } from 'taskop-core';

import { OperationError } from '../../shared/index.ts';

import type { OperationsText } from '../../shared/index.ts';

import type { DirectoryEntry, PickKind } from './pick.types.ts';

export const UpValue = 'up';
export const HereValue = 'here';

// a prefix keeps a folder named `up` apart from the step up
export type PickValue = `directory:${string}` | `file:${string}` | typeof HereValue | typeof UpValue;

type SelectOption<Value extends string> = AskSelectOptions<Value>['options'][number];

export const normalizeRoot = (root: string): string => {
	if (!path.posix.isAbsolute(root)) {
		throw new OperationError('operations.file.pick-relative-root', { root });
	}

	const normalized = path.posix.normalize(root);

	return normalized.length > 1 ? normalized.replace(/\/+$/, '') : normalized;
};

export const isUnder = (root: string, candidate: string): boolean =>
	candidate === root || candidate.startsWith(root === '/' ? '/' : `${root}/`);

// `.sql` is `*.sql`; `*` and `?` never match `/`
const globToRegExp = (pattern: string): RegExp => {
	const glob = pattern.startsWith('.') ? `*${pattern}` : pattern;
	const source = glob
		.split('')
		.map((character) => {
			if (character === '*') {
				return '[^/]*';
			}

			return character === '?' ? '[^/]' : character.replace(/[$()+.[\\\]^{|}]/g, '\\$&');
		})
		.join('');

	return new RegExp(`^${source}$`);
};

export const matchesFilter = (name: string, filter: readonly string[] | undefined): boolean =>
	filter === undefined || filter.length === 0 || filter.some((pattern) => globToRegExp(pattern).test(name));

// UTC: the same answer for the laptop and the host
const formatModifiedAt = (date: Date): string => `${date.toISOString().slice(0, 16).replace('T', ' ')} UTC`;

const isChoosableFile = (entry: DirectoryEntry): boolean => entry.type === 'file' || entry.type === 'symlink';

export interface PickOptionsInput {
	readonly entries: readonly DirectoryEntry[];
	readonly kind: PickKind;
	readonly filter?: readonly string[];
	readonly directory: string;
	readonly atRoot: boolean;
}

const directoryOption = (entry: DirectoryEntry): SelectOption<PickValue> => ({
	value: `directory:${entry.name}`,
	label: `${entry.name}/`,
});

const fileOption = (entry: DirectoryEntry): SelectOption<PickValue> => {
	const modifiedAt = formatModifiedAt(entry.modifiedAt);

	if (entry.type === 'symlink') {
		return {
			value: `file:${entry.name}`,
			label: `${entry.name} → ${entry.target ?? ''}`,
			hint: { code: 'operations.file.pick-symlink', params: { modifiedAt } } satisfies OperationsText,
		};
	}

	return { value: `file:${entry.name}`, label: entry.name, hint: `${formatBytes(entry.size)} · ${modifiedAt}` };
};

// `..`, «choose this folder», the folders by name, then the files from the newest
export const buildPickOptions = ({ entries, kind, filter, directory, atRoot }: PickOptionsInput): SelectOption<PickValue>[] => {
	const directories = entries
		.filter((entry) => entry.type === 'directory')
		.toSorted((first, second) => first.name.localeCompare(second.name));
	const files = kind === 'directory'
		? []
		: entries
			.filter((entry) => isChoosableFile(entry) && matchesFilter(entry.name, filter))
			.toSorted((first, second) => second.modifiedAt.getTime() - first.modifiedAt.getTime());
	const options: SelectOption<PickValue>[] = [];

	if (!atRoot) {
		options.push({ value: UpValue, label: '..', hint: { code: 'operations.file.pick-up', params: {} } satisfies OperationsText });
	}

	if (kind !== 'file') {
		const here: OperationsText = { code: 'operations.file.pick-here', params: {} };

		options.push({ value: HereValue, label: here, hint: directory });
	}

	return [...options, ...directories.map(directoryOption), ...files.map(fileOption)];
};

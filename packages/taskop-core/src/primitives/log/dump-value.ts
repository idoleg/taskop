import { isTaskopError } from 'taskop-shell/errors';

import { isRemoteSecretExpression, isSecretValue } from '../../execution/index.ts';

import type { DumpValue } from '../../services/index.ts';

// enough for facts and `docker inspect`; a deeper value is a sign of dumping the wrong thing
const MaxDepth = 8;
const MaxItems = 100;
const MaxStringLength = 2000;

// The cut parts are counts, not words: `…+1200` after a string, a `…` key or item with the number of the rest.
const MoreKey = '…';

const cutString = (text: string): string => (
	text.length > MaxStringLength ? `${text.slice(0, MaxStringLength)}…+${text.length - MaxStringLength}` : text
);

const describeShallow = (value: object): string => {
	if (Array.isArray(value)) {
		return `[Array(${value.length})]`;
	}

	const name = value.constructor?.name;

	return name === undefined || name === 'Object' ? '[Object]' : `[${name}]`;
};

// Turns any value into JSON with markers (DumpValue). `maskKey` — object keys: the masker of the event bus reaches only
// the values. A secret is `***` here and not only in the masker: a value too short to register is still branded.
export const toDumpValue = (value: unknown, maskKey: (key: string) => string): DumpValue => {
	// the objects on the path to the current one, not every object seen: a shared one is shown each time
	const ancestors = new Set<object>();

	const visitEntries = (entries: readonly (readonly [string, unknown])[], depth: number): DumpValue => {
		const shown = entries
			.slice(0, MaxItems)
			.map(([key, item]): [string, DumpValue] => [maskKey(key), visit(item, depth + 1)]);
		const rest = entries.length > MaxItems ? [[MoreKey, entries.length - MaxItems] as const] : [];

		return Object.fromEntries([...shown, ...rest]);
	};

	const visitItems = (items: readonly unknown[], depth: number): DumpValue => [
		...items.slice(0, MaxItems).map((item) => visit(item, depth + 1)),
		...(items.length > MaxItems ? [{ [MoreKey]: items.length - MaxItems }] : []),
	];

	const visitObject = (item: object, depth: number): DumpValue => {
		if (item instanceof Date) {
			return Number.isNaN(item.getTime()) ? '[Invalid Date]' : item.toISOString();
		}

		if (item instanceof RegExp || item instanceof URL) {
			return String(item);
		}

		if (ArrayBuffer.isView(item)) {
			return `<${item.constructor.name} ${item.byteLength} B>`;
		}

		if (depth >= MaxDepth) {
			return describeShallow(item);
		}

		if (item instanceof Error) {
			// the message of a coded error is only its code: what it is about is in `details`
			const coded = isTaskopError(item) ? [['code', item.code] as const, ['details', item.details] as const] : [];

			return visitEntries([
				['name', item.name],
				['message', item.message],
				...coded,
				...(item.cause === undefined ? [] : [['cause', item.cause] as const]),
			], depth);
		}

		if (Array.isArray(item) || item instanceof Set) {
			return visitItems([...item], depth);
		}

		if (item instanceof Map) {
			const entries = [...item.entries()];

			return entries.every(([key]) => typeof key === 'string' || typeof key === 'number')
				? visitEntries(entries.map(([key, entry]) => [String(key), entry]), depth)
				: visitItems(entries, depth);
		}

		// like `JSON.stringify`: an optional field set to `undefined` is the same as a missing one
		const definedEntries = Object.entries(item).filter(([, entry]) => entry !== undefined);

		return visitEntries(definedEntries, depth);
	};

	const visit = (item: unknown, depth: number): DumpValue => {
		switch (typeof item) {
			case 'string':
				return isSecretValue(item) ? '***' : cutString(item);
			case 'number':
				return Number.isFinite(item) ? item : `[${item}]`;
			case 'boolean':
				return item;
			case 'bigint':
				return `${item}n`;
			case 'undefined':
				return '[undefined]';
			case 'symbol':
				return item.toString();
			case 'function':
				return `[Function ${item.name || 'anonymous'}]`;
			default:
				break;
		}

		if (typeof item !== 'object' || item === null) {
			return null;
		}

		if (isRemoteSecretExpression(item)) {
			return `<remote:${item.label}>`;
		}

		if (ancestors.has(item)) {
			return '[Circular]';
		}

		ancestors.add(item);

		try {
			return visitObject(item, depth);
		} finally {
			ancestors.delete(item);
		}
	};

	return visit(value, 0);
};

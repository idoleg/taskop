import type { ShellValueType } from '../errors/index.ts';

import { RawShell } from './raw-shell.ts';
import type { ShellPart } from './raw-shell.types.ts';
import { ShellScriptArgument } from './script-argument.ts';
import { ShellArgumentError } from './shell-argument-error.ts';

export interface TemplateParts {
	readonly parts: readonly ShellPart[];
	// the number of the `${}` each value part came from, nested ones too, from 1
	readonly positions: readonly number[];
}

const describeValue = (value: unknown): ShellValueType => {
	if (value === null) {
		return 'null';
	}

	if (Array.isArray(value)) {
		return 'nested-array';
	}

	const type = typeof value;

	// a finite number is a valid value: only `NaN` and `Infinity` get here
	return type === 'number' ? 'non-finite-number' : type;
};

const itemParts = (item: unknown, position: number): readonly ShellPart[] => {
	if (item instanceof RawShell) {
		return item.parts;
	}

	if (item instanceof ShellScriptArgument) {
		return [{ kind: 'script', shell: item.shell }];
	}

	// digits, a sign, a point and an exponent can't run anything: a number goes in as a code part, as it is
	if (typeof item === 'number' && Number.isFinite(item)) {
		return [{ kind: 'code', text: String(item) }];
	}

	// NUL is rejected by the `RawShell` constructor, for hand-built parts too
	if (typeof item === 'string') {
		return [{ kind: 'value', value: item, bypassed: false }];
	}

	throw new ShellArgumentError('shell.value.type', { position, type: describeValue(item) });
};

/** The parts of a template: its literals as code, its values formatted, nested commands spread. */
export const templateParts = (strings: readonly string[], values: readonly unknown[]): TemplateParts => {
	const parts: ShellPart[] = [];
	const positions: number[] = [];

	const appendCode = (text: string): void => {
		if (text !== '') {
			parts.push({ kind: 'code', text });
		}
	};

	appendCode(strings[0]);
	values.forEach((value, index) => {
		const position = index + 1;
		const items: readonly unknown[] = Array.isArray(value) ? value : [value];

		items.forEach((item, itemIndex) => {
			if (itemIndex > 0) {
				appendCode(' ');
			}

			itemParts(item, position).forEach((part) => {
				if (part.kind !== 'code') {
					positions.push(position);
				}

				parts.push(part);
			});
		});
		appendCode(strings[index + 1]);
	});

	return { parts, positions };
};

export const containsUnescaped = (value: unknown): boolean => {
	if (Array.isArray(value)) {
		return value.some(containsUnescaped);
	}

	if (value instanceof ShellScriptArgument) {
		return value.shell.unescaped;
	}

	return value instanceof RawShell && value.unescaped;
};

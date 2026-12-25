import type { RawShell } from './raw-shell.ts';
import type { ValueReference } from './raw-shell.types.ts';
import { quoteShellArgument } from './shell-quote.ts';

// reserved for the prologue: code of a command must not assign variables named so
const VariablePrefix = '__tq';

const referenceTo = (name: string, reference: ValueReference): string => {
	// `"` would stay in the text of a heredoc body, where nothing is split or globbed anyway
	if (reference === 'heredoc') {
		return `\${${name}}`;
	}

	// exact as one word in plain code and inside double quotes alike: a quoted expansion inside an unquoted `${…+…}`
	return `\${${name}+"$${name}"}`;
};

/**
 * The script to run for a `RawShell`: a prologue line `__tq1='…'; __tq2='…'` with every distinct value, then the code
 * with each value as a reference to its variable, so no value is ever parsed as code. Without values it is `text`
 * itself. Pass it to a shell as one script; never run `text`.
 */
export const toScript = (shell: RawShell): string => {
	const numbers = new Map<string, number>();
	let valueIndex = 0;

	const body = shell.parts.map((part) => {
		if (part.kind === 'code') {
			return part.text;
		}

		const reference = shell.references[valueIndex];
		// a script part reaches its shell as one value: its own script, with its own prologue
		const value = part.kind === 'value' ? part.value : toScript(part.shell);
		let number = numbers.get(value);

		valueIndex += 1;

		if (number === undefined) {
			number = numbers.size + 1;
			numbers.set(value, number);
		}

		return referenceTo(`${VariablePrefix}${number}`, reference);
	});
	const assignments = [...numbers.keys()].map((value, index) => `${VariablePrefix}${index + 1}=${quoteShellArgument(value)}`);

	if (assignments.length === 0) {
		return body.join('');
	}

	// a line of its own: bash quotes the line of a syntax error, and a syntax error on the first line of the code
	// must not show the values
	return `${assignments.join('; ')}\n${body.join('')}`;
};

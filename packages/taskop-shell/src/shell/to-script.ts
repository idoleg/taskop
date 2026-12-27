import type { RawShell } from './raw-shell.ts';
import { quoteShellArgument } from './shell-quote.ts';

// reserved for the prologue: code of a command must not assign variables named so
const VariablePrefix = '__tq';

/**
 * The script to run for a `RawShell`: a prologue line `__tq1='…'; __tq2='…'` with every distinct value, then the code
 * with each value as a reference to its variable, so no value is ever parsed as code. Without values it is `text`
 * itself. Pass it to a shell as one script, also as an argument of a nested one: rawShell`sh -c ${toScript(inner)}`.
 */
export const toScript = (shell: RawShell): string => {
	const names = new Map<string, string>();

	const body = shell.parts.map((part) => {
		if (part.kind === 'code') {
			return part.text;
		}

		const name = names.get(part.value) ?? `${VariablePrefix}${names.size + 1}`;

		names.set(part.value, name);

		// exact as one word in plain code and inside double quotes alike: a quoted expansion inside an unquoted `${…+…}`
		return `\${${name}+"$${name}"}`;
	});

	if (names.size === 0) {
		return body.join('');
	}

	const assignments = [...names].map(([value, name]) => `${name}=${quoteShellArgument(value)}`);

	// a line of its own: bash quotes the line of a syntax error, and a syntax error on the first line of the code
	// must not show the values
	return `${assignments.join('; ')}\n${body.join('')}`;
};

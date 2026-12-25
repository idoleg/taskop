import { RawShell, ShellScriptArgument } from 'taskop-shell';
import type { ShellPart } from 'taskop-shell';

import type { SecretMasker } from '../services/index.ts';

import { SecretArgumentError } from './exec-errors.ts';
import { isRemoteSecretExpression } from './secrets/index.ts';
import type { SecretValue } from './secrets/index.ts';

// An explicit bypass: the secret becomes a command argument and is visible in `ps` on the host.
export const unsafeSecretArg = (value: SecretValue): RawShell => new RawShell([{ kind: 'value', value, bypassed: true }], false);

const isSecretKey = (value: unknown): boolean => (
	typeof value === 'object'
	&& value !== null
	&& 'read' in value
	&& typeof value.read === 'function'
);

const checkedTextOf = (part: ShellPart): string => {
	if (part.kind === 'code') {
		return part.text;
	}

	// a script argument reaches the host's argv as one value: its own code and values are checked like the outer ones
	if (part.kind === 'script') {
		return checkedTextOfShell(part.shell);
	}

	// the explicit bypass becomes a blank, so it neither matches nor joins its neighbours into a match
	return part.bypassed ? ' ' : part.value;
};

// Values are checked as they are, not quoted: a secret with a `'` changes in the quoted text and would slip past.
// Joined with the code, a secret split across code and values, or across two glued values, is still found.
const checkedTextOfShell = ({ parts }: RawShell): string => parts.map(checkedTextOf).join('');

// `SecretValue` is a plain string at runtime, so values are recognised by the masker; a secret inside
// a longer value (`Bearer ${token}`) would end up in argv just the same. A ready `RawShell` (`rawShell` in
// `*.commands.ts`, `raw()`) is checked by its parts, except the values `unsafeSecretArg` put in.
const isSecret = (value: unknown, masker: SecretMasker): boolean => (
	isSecretKey(value)
	|| (typeof value === 'string' && masker.containsSecret(value))
	|| (value instanceof RawShell && masker.containsSecret(checkedTextOfShell(value)))
	|| (value instanceof ShellScriptArgument && masker.containsSecret(checkedTextOfShell(value.shell)))
);

export const assertNoSecretArguments = (values: readonly unknown[], masker: SecretMasker): void => {
	values.forEach((value, index) => {
		const items: readonly unknown[] = Array.isArray(value) ? value : [value];

		if (items.some(isRemoteSecretExpression)) {
			throw new SecretArgumentError(index + 1, 'remote');
		}

		if (items.some((item) => isSecret(item, masker))) {
			throw new SecretArgumentError(index + 1);
		}
	});
};

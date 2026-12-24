import { quoteShellArgument, RawShell } from 'taskop-shell';

import type { SecretMasker } from '../services/index.ts';

import { SecretArgumentError } from './exec-errors.ts';
import { isRemoteSecretExpression } from './secrets/index.ts';
import type { SecretValue } from './secrets/index.ts';

// An explicit bypass: the secret becomes a command argument and is visible in `ps` on the host.
export const unsafeSecretArg = (value: SecretValue): RawShell => {
	const quoted = quoteShellArgument(value);

	return new RawShell(quoted, false, [quoted], true);
};

const isSecretKey = (value: unknown): boolean => (
	typeof value === 'object'
	&& value !== null
	&& 'read' in value
	&& typeof value.read === 'function'
);

// The text without the bypassed fragments: what the runtime checks look at.
const checkedText = ({ text, bypassed }: RawShell): string =>
	bypassed.reduce((remaining, fragment) => remaining.split(fragment).join(' '), text);

// `SecretValue` is a plain string at runtime, so values are recognised by the masker; a secret inside
// a longer value (`Bearer ${token}`) would end up in argv just the same. A ready `RawShell` (`rawShell` in
// `*.commands.ts`, `raw()`) holds its values as text already: its text is checked, except what `unsafeSecretArg` put in.
const isSecret = (value: unknown, masker: SecretMasker): boolean => (
	isSecretKey(value)
	|| (typeof value === 'string' && masker.containsSecret(value))
	|| (value instanceof RawShell && masker.containsSecret(checkedText(value)))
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

import { InvalidArgumentError } from 'commander';
import { parseDuration } from 'taskop-core/client';

import { cliText, renderError } from '../../messages/index.ts';

// `--hosts web1,public --hosts web2` → ['web1', 'public', 'web2']. An empty value is an error, not a missing flag:
// `taskop disconnect --hosts "$HOSTS"` with an empty variable must not close the connections of every host.
export const parseList = (value: string, previous: readonly string[] | undefined): string[] => {
	const items = value.split(',').map((item) => item.trim()).filter((item) => item.length > 0);

	if (items.length === 0) {
		throw new InvalidArgumentError(cliText('cli.option.empty-list'));
	}

	return [...previous ?? [], ...items];
};

export const parseTimeout = (value: string): number => {
	try {
		return parseDuration(value);
	} catch (error) {
		throw new InvalidArgumentError(renderError(error));
	}
};

// `--var tables=users,orders --var dryRun=1` → { tables: 'users,orders', dryRun: '1' }
export const parseVar = (value: string, previous: Readonly<Record<string, string>> | undefined): Record<string, string> => {
	const separator = value.indexOf('=');

	if (separator <= 0) {
		throw new InvalidArgumentError(cliText('cli.option.invalid-var', { value }));
	}

	return { ...previous, [value.slice(0, separator)]: value.slice(separator + 1) };
};

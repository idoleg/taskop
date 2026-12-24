// Characters that no POSIX shell treats specially; such arguments stay readable in logs.
const SafeArgumentPattern = /^[A-Za-z0-9_/.,:=@%+-]+$/;

const quoteWith = (value: string, escapeQuote: string): string => {
	if (value === '') {
		return `''`;
	}

	if (SafeArgumentPattern.test(value)) {
		return value;
	}

	return `'${value.replaceAll(`'`, escapeQuote)}'`;
};

/**
 * Quotes a value as one shell argument; a safe value stays as it is.
 * POSIX single quotes, not `quote()` from zx: zx emits bash-only `$'…'`, but the outer `bash -c …`
 * is parsed by the login shell of the remote user, which may be dash.
 */
export const quoteShellArgument = (value: string): string => quoteWith(value, `'\\''`);

/** Quotes a value for `rsync -e`: rsync splits it by itself and knows quotes but not backslashes. */
export const quoteRsyncArgument = (value: string): string => quoteWith(value, `''`);

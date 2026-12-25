/**
 * Where in shell code a value may not go: a reference to a variable stays one exact word only where the shell reads
 * words, so every place where the text is evaluated again or read as a name or a number is here.
 */
export type UnsafeShellContext
	= | 'arithmetic'
		| 'backticks'
		| 'case'
		| 'comment'
		| 'dollar'
		| 'escaped'
		| 'heredoc'
		| 'parameter-expansion'
		| 'single-quotes'
		| 'tilde'
		| 'unknown';

/** Where a value may go: plain code and double quotes take the `word` reference, an unquoted heredoc body `heredoc`. */
export type SafeShellContext = 'code' | 'double-quotes' | 'heredoc-body';

export type ShellContext = SafeShellContext | UnsafeShellContext;

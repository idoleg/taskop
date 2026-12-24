/** Where in shell code a value may not go: its POSIX quoting holds only where the code itself is parsed. */
export type UnsafeShellContext = 'comment' | 'double-quotes' | 'heredoc' | 'single-quotes';

export type ShellContext = 'code' | UnsafeShellContext;

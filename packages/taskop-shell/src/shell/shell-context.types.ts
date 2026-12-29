/** Where a string value may not go: a reference to a variable doesn't work there, or bash evaluates its text. */
export type UnsafeShellContext = 'arithmetic' | 'comment' | 'escaped' | 'heredoc' | 'single-quotes';

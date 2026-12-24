import type { ShellContext } from './shell-context.types.ts';

interface CodeFrame {
	readonly kind: 'code';
	// what ends this code: `)` of `$(…)`, a backtick; the top level has nothing
	readonly closer?: ')' | '`';
	// `(` inside `$(…)` that are not closed yet: a subshell or arithmetic
	depth: number;
}

interface QuoteFrame {
	readonly kind: 'double-quotes' | 'single-quotes';
	// `$'…'` knows backslash escapes, `'…'` does not
	readonly escapes: boolean;
}

interface CommentFrame {
	readonly kind: 'comment';
}

type Frame = CodeFrame | CommentFrame | QuoteFrame;

interface Heredoc {
	readonly delimiter: string;
	// `<<-` strips leading tabs from the lines, the delimiter line too
	readonly stripTabs: boolean;
}

// After these a new word starts, so `#` there opens a comment.
const WordBoundaryPattern = /[\s;&|()<>]/;

const QuotesInDelimiterPattern = /['"\\]/g;

const LeadingTabsPattern = /^\t+/;

const lineEndOf = (code: string, from: number): number => {
	const lineEnd = code.indexOf('\n', from);

	return lineEnd === -1 ? code.length : lineEnd;
};

/**
 * The context of each of `offsets` in shell code: code, quotes, a comment or a heredoc body.
 * A small POSIX lexer, not a parser: enough to tell whether a quoted value stays one argument there.
 * Known gap: `)` of a `case` pattern inside `$(…)` closes the substitution early.
 */
export const shellContextsAt = (code: string, offsets: ReadonlySet<number>): Map<number, ShellContext> => {
	const contexts = new Map<number, ShellContext>();
	const root: CodeFrame = { kind: 'code', depth: 0 };
	const frames: Frame[] = [root];
	let heredocs: Heredoc[] = [];
	let wordStart = true;
	let index = 0;

	const markRange = (from: number, to: number, context: ShellContext): void => {
		offsets.forEach((offset) => {
			if (offset >= from && offset < to && !contexts.has(offset)) {
				contexts.set(offset, context);
			}
		});
	};

	// From the line after `<<`: every pending heredoc body, one after another.
	const skipHeredocBodies = (start: number): number => {
		const end = heredocs.reduce(
			(lineStart, { delimiter, stripTabs }) => {
				let cursor = lineStart;

				while (cursor < code.length) {
					const lineEnd = lineEndOf(code, cursor);
					const line = code.slice(cursor, lineEnd);

					markRange(cursor, lineEnd, 'heredoc');
					cursor = lineEnd + 1;

					if ((stripTabs ? line.replace(LeadingTabsPattern, '') : line) === delimiter) {
						break;
					}
				}

				return cursor;
			},
			start,
		);

		heredocs = [];

		return end;
	};

	// At `<<`: remembers the delimiter, the body starts on the next line.
	const readHeredocDelimiter = (start: number): number => {
		let cursor = start + 2;
		const stripTabs = code[cursor] === '-';

		if (stripTabs) {
			cursor += 1;
		}

		while (code[cursor] === ' ' || code[cursor] === '\t') {
			cursor += 1;
		}

		const wordFrom = cursor;

		while (cursor < code.length && !WordBoundaryPattern.test(code.charAt(cursor))) {
			cursor += 1;
		}

		heredocs.push({ delimiter: code.slice(wordFrom, cursor).replace(QuotesInDelimiterPattern, ''), stripTabs });
		markRange(start, cursor, 'code');

		return cursor;
	};

	const stepCode = (frame: CodeFrame): void => {
		const char = code.charAt(index);
		const next = code.charAt(index + 1);

		if (char === '\\') {
			index += 2;
			wordStart = false;

			return;
		}

		if (char === '#' && wordStart) {
			frames.push({ kind: 'comment' });
			index += 1;

			return;
		}

		if (char === '<' && next === '<') {
			// `<<<` is a here-string: a word, not a heredoc
			index = code.charAt(index + 2) === '<' ? index + 3 : readHeredocDelimiter(index);
			wordStart = false;

			return;
		}

		if (char === '\n') {
			index = heredocs.length > 0 ? skipHeredocBodies(index + 1) : index + 1;
			wordStart = true;

			return;
		}

		if (char === '$' && (next === '(' || next === `'`)) {
			frames.push(next === '(' ? { kind: 'code', closer: ')', depth: 0 } : { kind: 'single-quotes', escapes: true });
			index += 2;
			wordStart = next === '(';

			return;
		}

		if (char === `'` || char === '"') {
			frames.push({ kind: char === `'` ? 'single-quotes' : 'double-quotes', escapes: char === '"' });
		} else if (char === '`') {
			if (frame.closer === '`') {
				frames.pop();
			} else {
				frames.push({ kind: 'code', closer: '`', depth: 0 });
			}
		} else if (char === '(' && frame.closer === ')') {
			frame.depth += 1;
		} else if (char === ')' && frame.closer === ')') {
			if (frame.depth > 0) {
				frame.depth -= 1;
			} else {
				frames.pop();
			}
		}

		wordStart = WordBoundaryPattern.test(char) || (char === '`' && frame.closer !== '`');
		index += 1;
	};

	const stepQuotes = (frame: QuoteFrame): void => {
		const char = code.charAt(index);

		if (char === '\\' && frame.escapes) {
			index += 2;

			return;
		}

		if (frame.kind === 'single-quotes' ? char === `'` : char === '"') {
			frames.pop();
			wordStart = false;
		} else if (frame.kind === 'double-quotes' && char === '$' && code.charAt(index + 1) === '(') {
			frames.push({ kind: 'code', closer: ')', depth: 0 });
			index += 1;
		} else if (frame.kind === 'double-quotes' && char === '`') {
			frames.push({ kind: 'code', closer: '`', depth: 0 });
		}

		index += 1;
	};

	const stepComment = (): void => {
		// the newline itself belongs to the code: it may start heredoc bodies
		if (code.charAt(index) === '\n') {
			frames.pop();
		} else {
			index += 1;
		}
	};

	while (index < code.length) {
		const frame = frames.at(-1) ?? root;

		markRange(index, index + 1, frame.kind);

		if (frame.kind === 'code') {
			stepCode(frame);
		} else if (frame.kind === 'comment') {
			stepComment();
		} else {
			stepQuotes(frame);
		}
	}

	return contexts;
};

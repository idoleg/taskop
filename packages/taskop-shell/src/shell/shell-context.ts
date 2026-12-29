import type { UnsafeShellContext } from './shell-context.types.ts';

// What is open at a place of the code: double quotes, or `(` of `$(…)`, a subshell, arithmetic.
interface Frame {
	readonly closer: '"' | ')';
	// inside `$((…))` or `((…))`, however deep: the output of a nested `$(…)` is evaluated there too
	readonly arithmetic: boolean;
}

interface Heredoc {
	readonly delimiter: string;
	// `<<-` strips leading tabs from the lines, the delimiter line too
	readonly stripTabs: boolean;
}

// After these a new word starts, so `#` there opens a comment.
const WordBoundaryPattern = /[ \t\n;&|()<>]/;

const SingleQuotesPattern = /'[^']*'?|\$'(?:\\[\s\S]|[^'\\])*'?/y;

const CommentPattern = /#[^\n]*/y;

const HeredocPattern = /<<(-?)[ \t]*((?:'[^']*'|"[^"]*"|\\.|[^ \t\n;&|()<>'"\\])+)/y;

const DelimiterQuotesPattern = /['"\\]/g;

const LeadingTabsPattern = /^\t+/;

const ArithmeticPattern = /\$?\(\(/y;

const TestStartPattern = /\[\[\s/y;

const TestEndPattern = /\s\]\]/g;

const NumericOperatorPattern = /\s-(?:eq|ge|gt|le|lt|ne)\s/;

const matchAt = (pattern: RegExp, code: string, at: number): RegExpExecArray | null => {
	pattern.lastIndex = at;

	return pattern.exec(code);
};

// The index after the delimiter line of a heredoc whose body starts at `start`.
const heredocEnd = (code: string, start: number, { delimiter, stripTabs }: Heredoc): number => {
	let lineStart = start;

	while (lineStart < code.length) {
		const newline = code.indexOf('\n', lineStart);
		const lineEnd = newline === -1 ? code.length : newline;
		const line = code.slice(lineStart, lineEnd);

		lineStart = lineEnd + 1;

		if ((stripTabs ? line.replace(LeadingTabsPattern, '') : line) === delimiter) {
			return lineStart;
		}
	}

	return code.length;
};

// Whether `[[ … ]]` from `start` to `end` compares numbers: bash evaluates its operands then, `[` and `test` don't.
const isNumericTest = (code: string, start: number, end: number): boolean => NumericOperatorPattern.test(code.slice(start, end));

/**
 * Those of `offsets` in shell code where a value may not go. It finds the usual mistakes and lets through what it
 * doesn't recognize: a value is never parsed as code whatever this says (`toScript`), so a miss is not an injection
 * through quoting. Keep it small: don't teach it more of the shell grammar.
 */
export const unsafeContextsAt = (code: string, offsets: ReadonlySet<number>): Map<number, UnsafeShellContext> => {
	const contexts = new Map<number, UnsafeShellContext>();
	const frames: Frame[] = [];
	// opened by `<<` on the current line; their bodies start at its end
	let heredocs: Heredoc[] = [];
	let index = 0;

	const mark = (from: number, to: number, context: UnsafeShellContext): void => {
		for (let offset = from; offset < to; offset += 1) {
			if (offsets.has(offset)) {
				contexts.set(offset, context);
			}
		}
	};

	const skipTo = (end: number, context: UnsafeShellContext): void => {
		mark(index, end, context);
		index = end;
	};

	const stepCode = (char: string, arithmetic: boolean): void => {
		const wordStart = index === 0 || WordBoundaryPattern.test(code.charAt(index - 1));
		const quotes = matchAt(SingleQuotesPattern, code, index);
		const comment = wordStart && !arithmetic ? matchAt(CommentPattern, code, index) : null;
		// `<<` is a shift in arithmetic
		const heredoc = arithmetic ? null : matchAt(HeredocPattern, code, index);
		const testStart = wordStart ? matchAt(TestStartPattern, code, index) : null;
		const testEnd = testStart === null ? null : matchAt(TestEndPattern, code, index);

		if (testEnd !== null && isNumericTest(code, index, testEnd.index + 1)) {
			mark(index, testEnd.index, 'arithmetic');
		}

		if (quotes !== null) {
			skipTo(index + quotes[0].length, 'single-quotes');
		} else if (comment !== null) {
			skipTo(index + comment[0].length, 'comment');
		} else if (heredoc !== null) {
			heredocs.push({ delimiter: heredoc[2].replace(DelimiterQuotesPattern, ''), stripTabs: heredoc[1] === '-' });
			skipTo(index + heredoc[0].length, 'heredoc');
		} else if (code.startsWith('<<<', index)) {
			// a here-string: a word, not a heredoc
			index += 3;
		} else {
			if (char === '(') {
				frames.push({ closer: ')', arithmetic });
			} else if (char === ')' && frames.at(-1)?.closer === ')') {
				frames.pop();
			}

			index += 1;

			if (char === '\n') {
				heredocs.forEach((opened) => {
					skipTo(heredocEnd(code, index, opened), 'heredoc');
				});
				heredocs = [];
			}
		}
	};

	while (index < code.length) {
		const char = code.charAt(index);
		const next = code.charAt(index + 1);
		const frame = frames.at(-1);
		const arithmetic = frame?.arithmetic === true;
		const quoted = frame?.closer === '"';
		const arithmeticOpening = quoted && char !== '$' ? null : matchAt(ArithmeticPattern, code, index);

		if (arithmetic) {
			mark(index, index + 1, 'arithmetic');
		}

		if (char === '\\' || (char === '$' && offsets.has(index + 1))) {
			mark(index + 1, index + 2, 'escaped');
			index += 2;
		} else if (char === '$' && next === '$') {
			// the pid: a whole expansion, what follows is not glued to a `$`
			index += 2;
		} else if (arithmeticOpening !== null) {
			// one frame for each `(`
			frames.push({ closer: ')', arithmetic: true }, { closer: ')', arithmetic: true });
			index += arithmeticOpening[0].length;
		} else if (char === '$' && next === '(') {
			frames.push({ closer: ')', arithmetic });
			index += 2;
		} else if (char === '"') {
			if (quoted) {
				frames.pop();
			} else {
				frames.push({ closer: '"', arithmetic });
			}

			index += 1;
		} else if (quoted) {
			index += 1;
		} else {
			stepCode(char, arithmetic);
		}
	}

	return contexts;
};

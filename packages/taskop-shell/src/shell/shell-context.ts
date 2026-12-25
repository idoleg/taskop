import type { SafeShellContext, ShellContext, UnsafeShellContext } from './shell-context.types.ts';

type CodeContext = 'arithmetic' | 'code' | 'parameter-expansion';

// `)` of `$(…)`, `$((…))` and `((…))`, `}` of `${…}`, `]` of `$[…]` and of a subscript
type Closer = ')' | ']' | '}';

// `[[ … ]]` reads its operands as arithmetic only next to an operator like `-eq`, which may come after the value.
interface TestState {
	// the values inside the test, marked once its end shows how they are read
	readonly pending: number[];
	arithmetic: boolean;
	// the commands `[` and `test`, whose `-v` evaluates a subscript like `[[`: no groups, they end with the command
	readonly command?: TestCommand;
}

type TestCommand = '[' | 'test';

interface CodeFrame {
	readonly kind: 'code';
	// how the words here are read: `code` is the only one where the shell reads words
	readonly context: CodeContext;
	// what ends this code; the top level has nothing
	readonly closer?: Closer;
	// the words of `let`: read as code, evaluated as arithmetic, up to the end of the command
	readonly arithmeticWords?: boolean;
	// `name[…]` or `[…]` at the start of a word: a subscript, or a glob that only looks like one
	readonly subscript?: boolean;
	// the code of `[[ … ]]`, it ends at `]]` outside its groups
	readonly test?: TestState;
	// an extglob pattern like `@(…)`: bash reads `<<` there as a heredoc only sometimes
	readonly extglob?: boolean;
	// the next word names a command: after `;`, `|`, a newline, `then`, an assignment, a redirect…
	command: boolean;
	// a redirect operator was read in command position: the next word is its target, the command comes after it
	redirectTarget: boolean;
	// openers of `closer` that are not closed yet: `(` of a subshell, `{` of a nested brace; the `(` of a test's groups
	depth: number;
	// `${…}` inside double quotes: bash reads quotes there, dash reads them as characters
	readonly inQuotes: boolean;
}

interface QuoteFrame {
	readonly kind: 'double-quotes' | 'single-quotes';
	// `$'…'` knows backslash escapes, `'…'` does not
	readonly escapes: boolean;
}

// Read only to find where they end: a comment at the newline, backticks at the first unescaped backtick.
interface CommentFrame {
	readonly kind: 'comment';
}

interface BackticksFrame {
	readonly kind: 'backticks';
}

interface Heredoc {
	readonly delimiter: string;
	// `<<-` strips leading tabs from the lines, the delimiter line too
	readonly stripTabs: boolean;
	// `<<'EOF'`: the body is literal, in `<<EOF` a `\`+newline joins two lines
	readonly quoted: boolean;
}

// The body of an unquoted heredoc: like double quotes, but `"` is a character and it ends at the delimiter line.
interface HeredocBodyFrame {
	readonly kind: 'heredoc-body';
	readonly heredoc: Heredoc;
}

type Frame = BackticksFrame | CodeFrame | CommentFrame | HeredocBodyFrame | QuoteFrame;

interface OpenedFrame {
	readonly frame: Frame;
	// how many characters open it
	readonly length: number;
}

interface CodeFrameOptions {
	readonly depth?: number;
	readonly inQuotes?: boolean;
	readonly arithmeticWords?: boolean;
	readonly subscript?: boolean;
	readonly test?: TestState;
	readonly extglob?: boolean;
	readonly command?: boolean;
}

// A word as a keyword or an operator would read it, only to recognize one: never consumed as such.
interface Word {
	// the characters after quote removal, up to the first part that may expand to anything
	readonly literal: string;
	// a `$'…'` with escapes or a brace expansion: from there on the word may be anything
	readonly open: boolean;
}

// After these a new word starts, so `#` there opens a comment. Shells split words only by space, tab and newline.
const WordBoundaryPattern = /[ \t\n;&|()<>]/;

// in double quotes a backslash escapes only these
const DoubleQuoteEscapePattern = /\\([$`"\\\n])/g;

// a brace expansion: `{a,b}` or `{a..b}` up to the first `}`
const BraceExpansionPattern = /\{[^}\s]*(?:,|\.\.)[^}\s]*\}/y;

// Words after which the next word still names the command: `then let …`, `time -p let …`, `builtin let …`.
const CommandPrefixWords: ReadonlySet<string> = new Set([
	'!',
	'{',
	'builtin',
	'command',
	'coproc',
	'do',
	'elif',
	'else',
	'if',
	'then',
	'time',
	'until',
	'while',
]);

// an assignment before the command (`LANG=C let …`), whatever its value: `IFS=$'\n' let …`
const AssignmentPrefixPattern = /^[A-Za-z_]\w*(?:\[.*\])?\+?=/;

// an option of a prefix word (`time -p`), the fd of a redirect (`2>`)
const CommandPrefixPattern = /^(?:-|\d+$)/;

const CommandSeparators: ReadonlySet<string> = new Set([';', '&', '|', '(', ')', '\n']);

// These end a simple command: the words of `let`, `[` and `test`; `)` may close the `$(…)` around it.
const CommandEnds: ReadonlySet<string> = new Set([';', '&', '|', ')', '\n']);

const CaseKeywordPattern = /case(?:[ \t\n;&|()<>]|$)/y;

// bash opens a test at any metacharacter after `[[`: `[[(…)]]` is one
const TestKeywordPattern = /\[\[[ \t\n;&|()<>]/y;

// Operators of `[[ … ]]` that read their operands as arithmetic or as a variable name with a subscript.
const ArithmeticTestOperators: readonly string[] = ['-eq', '-ge', '-gt', '-le', '-lt', '-ne', '-R', '-v'];

// `[` and `test` compare numbers without evaluating them; only `-v` reads its operand as a name with a subscript (bash 4.2+)
const TestCommandOperators: readonly string[] = ['-v'];

const TestEndPattern = /\]\](?:[ \t\n;&|()<>]|$)/y;

const TestCommandEndPattern = /\](?:[ \t\n;&|()<>]|$)/y;

// `@(…)`, `?(…)`, `*(…)`, `+(…)`, `!(…)`; `!((` is `!` and arithmetic
const ExtglobPattern = /[@?*+!]\((?!\()/y;

// `name[` or a bare `[` at the start of a word, not the `[ ` of a test: a subscript of an assignment, `unset`, `declare`
// or an array literal is arithmetic. A glob like `[a-z]*` gets caught too, which only fails closed.
const SubscriptPattern = /(?:[A-Za-z_]\w*)?\[(?![ \t\n[])/y;

// where a glob that only looks like a subscript would end the word or the command
const SubscriptBreaks: ReadonlySet<string> = new Set([';', '&', '|', '\n']);

// A plain word, optionally quoted as a whole: any other delimiter is read differently by shells
const DelimiterPattern = /^(?:\w+|'\w+'|"\w+")$/;

const DelimiterQuotesPattern = /['"]/g;

const LeadingTabsPattern = /^\t+/;

const Openers: Readonly<Record<Closer, string>> = { ')': '(', ']': '[', '}': '{' };

const lineEndOf = (code: string, from: number): number => {
	const lineEnd = code.indexOf('\n', from);

	return lineEnd === -1 ? code.length : lineEnd;
};

const matchesAt = (pattern: RegExp, code: string, at: number): boolean => {
	pattern.lastIndex = at;

	return pattern.test(code);
};

const codeFrame = (context: CodeContext, closer: Closer | undefined, options: CodeFrameOptions = {}): CodeFrame => {
	const {
		depth = 0,
		inQuotes = false,
		arithmeticWords,
		subscript,
		test,
		extglob,
		command = false,
	} = options;

	return {
		kind: 'code',
		context,
		closer,
		arithmeticWords,
		subscript,
		test,
		extglob,
		command,
		redirectTarget: false,
		depth,
		inQuotes,
	};
};

// The index of the quote that closes the one at `start`, or the end of the code.
const closingQuoteOf = (code: string, start: number, quote: string, escapes: boolean): number => {
	let cursor = start + 1;

	while (cursor < code.length && code.charAt(cursor) !== quote) {
		cursor += escapes && code.charAt(cursor) === '\\' ? 2 : 1;
	}

	return cursor;
};

const doubleQuotedLiteral = (body: string): string => (
	body.replace(DoubleQuoteEscapePattern, (_, char: string) => (char === '\n' ? '' : char))
);

// The shell word at `start` up to an unquoted boundary, quotes removed. Expansions stay as written: a command named by
// one is out of scope. `$'…'` with an escape and a brace expansion may give any text, so the word is open from there.
const wordAt = (code: string, start: number): Word => {
	let cursor = start;
	let literal = '';

	while (cursor < code.length && !WordBoundaryPattern.test(code.charAt(cursor))) {
		const char = code.charAt(cursor);
		const next = code.charAt(cursor + 1);

		if (char === '\\') {
			literal += next === '\n' ? '' : next;
			cursor += 2;
		} else if (char === `'`) {
			const end = closingQuoteOf(code, cursor, `'`, false);

			literal += code.slice(cursor + 1, end);
			cursor = end + 1;
		} else if (char === '$' && next === `'`) {
			const end = closingQuoteOf(code, cursor + 1, `'`, true);
			const body = code.slice(cursor + 2, end);

			if (body.includes('\\')) {
				return { literal, open: true };
			}

			literal += body;
			cursor = end + 1;
		} else if (char === '"' || (char === '$' && next === '"')) {
			const opening = char === '"' ? cursor : cursor + 1;
			const end = closingQuoteOf(code, opening, '"', true);

			literal += doubleQuotedLiteral(code.slice(opening + 1, end));
			cursor = end + 1;
		} else if (char === '{' && code.charAt(cursor - 1) !== '$' && matchesAt(BraceExpansionPattern, code, cursor)) {
			return { literal, open: true };
		} else {
			literal += char;
			cursor += 1;
		}
	}

	return { literal, open: false };
};

// Whether the word may read as `text`: exactly, or for an open word, by its literal start.
const wordMayBe = ({ literal, open }: Word, text: string): boolean => (open ? text.startsWith(literal) : literal === text);

// After this word the next one still names the command; an empty word is no word, between blanks.
const keepsCommandPosition = ({ literal, open }: Word): boolean => {
	if (AssignmentPrefixPattern.test(literal)) {
		return true;
	}

	return !open && (literal === '' || CommandPrefixWords.has(literal) || CommandPrefixPattern.test(literal));
};

const contextOf = (frame: Frame): ShellContext => (frame.kind === 'code' ? frame.context : frame.kind);

const bodyLineOf = ({ stripTabs }: Heredoc, line: string): string => (stripTabs ? line.replace(LeadingTabsPattern, '') : line);

const isDelimiterLine = (heredoc: Heredoc, line: string): boolean => bodyLineOf(heredoc, line) === heredoc.delimiter;

// `EOF)` ends the body for bash inside `$(…)`, and not for dash: a line that only starts with the delimiter is unclear.
const startsWithDelimiter = (heredoc: Heredoc, line: string): boolean => bodyLineOf(heredoc, line).startsWith(heredoc.delimiter);

const isTestOrExtglob = (frame: Frame): boolean => frame.kind === 'code' && (frame.test !== undefined || frame.extglob === true);

// what may stay open when the code ends: the root, a comment, a simple command (`let`, `[`, `test`) that ends with it
const mayStayOpen = (frame: Frame, root: Frame): boolean => (
	frame === root
	|| frame.kind === 'comment'
	|| (frame.kind === 'code' && (frame.arithmeticWords === true || frame.test?.command !== undefined))
);

const isSafe = (context: ShellContext): context is SafeShellContext => (
	context === 'code' || context === 'double-quotes' || context === 'heredoc-body'
);

const isEvaluated = (frame: Frame): frame is CodeFrame => (
	frame.kind === 'code'
	&& (frame.context === 'arithmetic' || frame.context === 'parameter-expansion' || frame.arithmeticWords === true)
);

// Inside arithmetic or `${…}` even the output of a nested `$(…)` or a double-quoted word is read again as a number,
// a subscript or an offset: `$(( "${v}" ))`, `$((1 + $(echo ${v})))`. The outermost such frame names the place.
const valueContextOf = (frames: readonly Frame[], top: Frame): ShellContext => {
	const evaluated = frames.find(isEvaluated);

	if (evaluated !== undefined && evaluated.arithmeticWords === true) {
		return 'arithmetic';
	}

	if (evaluated !== undefined) {
		return evaluated.context;
	}

	return contextOf(top);
};

/**
 * The context of each of `offsets` in shell code. A small lexer that models only what bash and dash read alike:
 * at the first construct it doesn't model exactly, every later offset gets `unknown` (or `case`), never `code`.
 */
export const shellContextsAt = (code: string, offsets: ReadonlySet<number>): Map<number, ShellContext> => {
	const contexts = new Map<number, ShellContext>();
	const sortedOffsets = [...offsets].sort((first, second) => first - second);
	const root = codeFrame('code', undefined, { command: true });
	const frames: Frame[] = [root];
	// opened by `<<` on the current line; their bodies start at its end
	let heredocs: Heredoc[] = [];
	// the bodies that started at the last newline and are not read yet, in order
	let bodies: Heredoc[] = [];
	let wordStart = true;
	// set once the lexer may have lost track: every later offset gets it
	let lost: UnsafeShellContext | undefined;
	let nextOffset = 0;
	let index = 0;

	const lose = (context: UnsafeShellContext): void => {
		if (lost === undefined) {
			lost = context;
		}
	};

	// Even inside `$(…)` or quotes in the test: its operator reads their output again.
	const deferInTests = (offset: number, context: ShellContext): void => {
		if (!isSafe(context)) {
			return;
		}

		frames.forEach((frame) => {
			if (frame.kind === 'code' && frame.test !== undefined) {
				frame.test.pending.push(offset);
			}
		});
	};

	const closeTest = (test: TestState): void => {
		if (test.arithmetic) {
			test.pending.forEach((offset) => {
				contexts.set(offset, 'arithmetic');
			});
		}
	};

	// The lexer moves forward only, so the offsets are walked once; one it jumped over stays unmarked: unknown.
	const markRange = (from: number, to: number, context: ShellContext): void => {
		while (nextOffset < sortedOffsets.length && sortedOffsets[nextOffset] < to) {
			const offset = sortedOffsets[nextOffset];

			if (offset >= from) {
				contexts.set(offset, lost ?? context);
				deferInTests(offset, lost ?? context);
			}

			nextOffset += 1;
		}
	};

	const markAt = (offset: number, context: ShellContext): void => {
		markRange(offset, offset + 1, context);
	};

	// `\`+newline is removed before words are read: harmless after a blank, glued to a token it could join `<` and `<`.
	const skipContinuation = (): void => {
		const before = code.charAt(index - 1);

		if (before !== ' ' && before !== '\t') {
			lose('unknown');
		}

		index += 2;
	};

	//// Heredocs

	// A quoted body is literal, no value may go there: it is only skipped, its delimiter line too.
	const skipQuotedBody = (heredoc: Heredoc): void => {
		while (index < code.length) {
			const lineEnd = lineEndOf(code, index);
			const line = code.slice(index, lineEnd);

			markRange(index, lineEnd + 1, 'heredoc');
			index = lineEnd + 1;

			if (isDelimiterLine(heredoc, line)) {
				return;
			}

			if (startsWithDelimiter(heredoc, line)) {
				lose('unknown');
			}
		}
	};

	// At the start of a line: the next body of `bodies`, quoted ones skipped; an unquoted one is read by its own frame.
	const startHeredocBodies = (): void => {
		while (bodies.length > 0) {
			const [heredoc, ...rest] = bodies;

			bodies = rest;

			if (!heredoc.quoted) {
				frames.push({ kind: 'heredoc-body', heredoc });

				return;
			}

			skipQuotedBody(heredoc);
		}
	};

	// At `<<`: remembers the delimiter, the body starts on the next line.
	const readHeredocDelimiter = (start: number): number => {
		let cursor = start + 2;
		const stripTabs = code.charAt(cursor) === '-';

		if (stripTabs) {
			cursor += 1;
		}

		while (code.charAt(cursor) === ' ' || code.charAt(cursor) === '\t') {
			cursor += 1;
		}

		const wordFrom = cursor;

		while (cursor < code.length && !WordBoundaryPattern.test(code.charAt(cursor))) {
			cursor += 1;
		}

		const word = code.slice(wordFrom, cursor);
		const delimiter = word.replace(DelimiterQuotesPattern, '');

		// from right after `<<`: a value that starts with `-` would read as `<<-`
		markRange(start + 2, cursor, 'heredoc');

		if (!DelimiterPattern.test(word)) {
			lose('unknown');
		}

		heredocs.push({ delimiter, stripTabs, quoted: delimiter !== word });

		return cursor;
	};

	// At `<<` in code: a heredoc, a here-string or a shift.
	const stepRedirect = (frame: CodeFrame): void => {
		// bash reads `<<` in a `[[` test or an extglob pattern as a heredoc or as characters depending on where it is
		if (frames.some(isTestOrExtglob)) {
			lose('unknown');
		}

		if (code.charAt(index + 2) === '<') {
			// `<<<` is a here-string: a word, not a heredoc
			frame.redirectTarget = frame.command;
			index += 3;
			wordStart = true;

			return;
		}

		// a shift in `((…))` or `$[…]` is a heredoc to dash, which has neither
		if (frame.context !== 'code') {
			lose('unknown');
			index += 2;

			return;
		}

		index = readHeredocDelimiter(index);
		wordStart = false;
	};

	const stepNewline = (frame: CodeFrame): void => {
		frame.command = true;
		index += 1;
		wordStart = true;
		bodies = heredocs;
		heredocs = [];
		startHeredocBodies();
	};

	//// Opening frames

	const push = ({ frame, length }: OpenedFrame): void => {
		frames.push(frame);
		index += length;
		wordStart = frame.kind === 'code' && frame.context === 'code';
	};

	// At the start of a word of plain code: what no `$` or `((` announces — the words of `let`, a test, a subscript.
	const pushWord = (frame: CodeFrame): boolean => {
		const word = wordAt(code, index);
		const empty = word.literal === '' && !word.open;

		// bash rejects a quoted operator in `[[` as a syntax error; `[` and `test` get `$'\x2dv'` as `-v`
		const keyword = frame.test?.command === undefined;
		const operators = keyword ? ArithmeticTestOperators : TestCommandOperators;
		const operatorWord = !keyword || !word.open;

		if (frame.test !== undefined && operatorWord && operators.some((operator) => wordMayBe(word, operator))) {
			frame.test.arithmetic = true;
		}

		// only a command named `let` is one: `echo let` is text
		if (frame.command && !frame.redirectTarget && wordMayBe(word, 'let')) {
			frame.command = false;
			// nothing consumed: the code path reads the word itself, its quotes included
			push({ frame: codeFrame('code', undefined, { arithmeticWords: true }), length: 0 });

			return true;
		}

		// a word that may be `test` but isn't exactly `[` ends only with the command: `]` there may be an operand
		if (frame.command && !frame.redirectTarget && (wordMayBe(word, '[') || wordMayBe(word, 'test'))) {
			const command: TestCommand = !word.open && word.literal === '[' ? '[' : 'test';

			frame.command = false;
			push({ frame: codeFrame('code', undefined, { test: { pending: [], arithmetic: false, command } }), length: 0 });

			return true;
		}

		if (frame.redirectTarget && !empty) {
			frame.redirectTarget = false;
		} else {
			frame.command = frame.command && keepsCommandPosition(word);
		}

		if (matchesAt(TestKeywordPattern, code, index)) {
			push({ frame: codeFrame('code', undefined, { test: { pending: [], arithmetic: false } }), length: '[['.length });

			return true;
		}

		SubscriptPattern.lastIndex = index;

		const subscript = SubscriptPattern.exec(code);

		if (subscript !== null) {
			push({ frame: codeFrame('arithmetic', ']', { subscript: true }), length: subscript[0].length });

			return true;
		}

		return false;
	};

	// At `$`: marks the place right after it, opens what it starts. Inside double quotes `$'` is not ANSI-C quoting.
	const pushDollar = (inQuotes: boolean): boolean => {
		const next = code.charAt(index + 1);

		// before opening anything: a quoted value right after `$` would read as `$'…'`
		markAt(index + 1, 'dollar');

		if (next === '(' && code.charAt(index + 2) === '(') {
			push({ frame: codeFrame('arithmetic', ')', { depth: 1 }), length: 3 });
		} else if (next === '(') {
			push({ frame: codeFrame('code', ')', { command: true }), length: 2 });
		} else if (next === '{') {
			push({ frame: codeFrame('parameter-expansion', '}', { inQuotes }), length: 2 });
		} else if (next === '[') {
			push({ frame: codeFrame('arithmetic', ']'), length: 2 });
		} else if (next === `'` && !inQuotes) {
			push({ frame: { kind: 'single-quotes', escapes: true }, length: 2 });
		} else {
			return false;
		}

		return true;
	};

	//// Code

	// `[` ends at a `]` word, both commands at the end of the command; `]` is read again as a word of the enclosing code.
	const stepTestCommandEnd = (test: TestState, char: string): boolean => {
		const closingBracket = test.command === '[' && wordStart && matchesAt(TestCommandEndPattern, code, index);

		if (!closingBracket && !CommandEnds.has(char)) {
			return false;
		}

		closeTest(test);
		frames.pop();

		return true;
	};

	// At the end of a `let` or of a test: the enclosing code reads this character again.
	const stepFrameEnd = (frame: CodeFrame): boolean => {
		const char = code.charAt(index);
		const redirect = char === '<' || char === '>' || (char === '&' && code.charAt(index + 1) === '>');

		// a redirect or a `(` among the words of `let`: which words it takes is not modelled
		if (frame.arithmeticWords === true && (redirect || char === '(')) {
			lose('unknown');
		}

		if (frame.arithmeticWords === true && CommandEnds.has(char)) {
			frames.pop();

			return true;
		}

		// a glob like `[x #]` that only looks like a subscript: bash ends the word or the command there
		if (frame.subscript === true && (SubscriptBreaks.has(char) || (char === '#' && wordStart))) {
			lose('unknown');
		}

		if (frame.test?.command !== undefined && stepTestCommandEnd(frame.test, char)) {
			return true;
		}

		if (frame.test !== undefined && frame.depth === 0 && wordStart && matchesAt(TestEndPattern, code, index)) {
			closeTest(frame.test);
			frames.pop();

			return true;
		}

		return false;
	};

	// The `(` and `)` of a test group: a `]]` inside one, as in a `=~` regex, doesn't end the test.
	const stepTestGroup = (frame: CodeFrame, char: string): void => {
		// an unescaped `(` in the words of `[` or `test` is not a group there
		if (char === '(' && frame.test?.command !== undefined) {
			lose('unknown');
		} else if (char === '(') {
			frame.depth += 1;
		} else if (char === ')' && frame.depth === 0) {
			lose('unknown');
		} else if (char === ')') {
			frame.depth -= 1;
		}
	};

	const stepBrackets = (frame: CodeFrame, char: string): void => {
		if (frame.test !== undefined) {
			stepTestGroup(frame, char);

			return;
		}

		if (frame.closer === undefined) {
			return;
		}

		if (char === Openers[frame.closer]) {
			frame.depth += 1;
		} else if (char === frame.closer && frame.depth > 0) {
			frame.depth -= 1;
		} else if (char === frame.closer) {
			frames.pop();

			// a heredoc whose body would start outside the code that opened it
			if (heredocs.length > 0) {
				lose('unknown');
			}
		}
	};

	// A separator starts a command; a redirect in command position takes the next word as its target.
	const stepCommandPosition = (frame: CodeFrame, char: string): void => {
		if (CommandSeparators.has(char)) {
			frame.command = true;
		} else if ((char === '<' || char === '>') && frame.command) {
			frame.redirectTarget = true;
		}
	};

	const stepBackslash = (): void => {
		if (code.charAt(index + 1) === '\n') {
			skipContinuation();

			return;
		}

		markAt(index + 1, 'escaped');
		index += 2;
		wordStart = false;
	};

	// One character that opens no frame of code: quotes, backticks, brackets, anything else.
	const stepCharacter = (frame: CodeFrame, char: string): void => {
		if (char === '~') {
			markAt(index + 1, 'tilde');
		}

		if ((char === `'` || char === '"') && frame.inQuotes) {
			lose('unknown');
		} else if (char === `'`) {
			frames.push({ kind: 'single-quotes', escapes: false });
		} else if (char === '"') {
			frames.push({ kind: 'double-quotes', escapes: true });
		} else if (char === '`') {
			frames.push({ kind: 'backticks' });
		} else {
			stepCommandPosition(frame, char);
			stepBrackets(frame, char);
		}

		wordStart = WordBoundaryPattern.test(char);
		index += 1;
	};

	const stepCode = (frame: CodeFrame): void => {
		const char = code.charAt(index);
		const next = code.charAt(index + 1);
		const plainCode = frame.context === 'code';

		if (stepFrameEnd(frame)) {
			return;
		}

		// before a backslash is read: `\let` is `let`
		if (wordStart && plainCode && pushWord(frame)) {
			return;
		}

		if (char === '\\') {
			stepBackslash();

			return;
		}

		// The `)` of a `case` pattern looks like the end of `$(…)`, and bash 3.2 misreads it too: no `case` grammar here.
		if (wordStart && frame.closer === ')' && matchesAt(CaseKeywordPattern, code, index)) {
			lose('case');
		}

		if (char === '#' && wordStart && plainCode) {
			frames.push({ kind: 'comment' });
			index += 1;
		} else if (char === '<' && next === '<') {
			stepRedirect(frame);
		} else if (char === '\n') {
			stepNewline(frame);
		} else if (char === '$' && pushDollar(frame.inQuotes)) {
			return;
		} else if (char === '(' && next === '(' && plainCode) {
			// anywhere, not only at a word start: `(` ends a word, so `for((`, `while((` and `!((` are arithmetic too
			push({ frame: codeFrame('arithmetic', ')', { depth: 1 }), length: 2 });
		} else if (plainCode && frame.test === undefined && matchesAt(ExtglobPattern, code, index)) {
			// in a test `!(` is a negated group, not a pattern
			push({ frame: codeFrame('code', ')', { extglob: true }), length: 2 });
		} else {
			stepCharacter(frame, char);
		}
	};

	//// Quotes, backticks, heredoc bodies, comments

	const stepQuotes = (frame: QuoteFrame): void => {
		const char = code.charAt(index);

		if (char === '\\' && frame.escapes) {
			if (frame.kind === 'double-quotes' && code.charAt(index + 1) === '\n') {
				skipContinuation();
			} else {
				markAt(index + 1, frame.kind === 'double-quotes' ? 'escaped' : frame.kind);
				index += 2;
			}

			return;
		}

		if (char === '\n' && heredocs.length > 0) {
			lose('unknown');
		}

		if (frame.kind === 'single-quotes' ? char === `'` : char === '"') {
			frames.pop();
			wordStart = false;
		} else if (frame.kind === 'double-quotes' && char === '$' && pushDollar(true)) {
			return;
		} else if (frame.kind === 'double-quotes' && char === '`') {
			frames.push({ kind: 'backticks' });
		}

		index += 1;
	};

	// Backticks strip a level of backslashes before their body is read again, so nothing inside is modelled.
	const stepBackticks = (): void => {
		const char = code.charAt(index);

		if (char === '\\') {
			markAt(index + 1, 'backticks');
			index += 2;

			return;
		}

		if (char === '`') {
			frames.pop();
			wordStart = false;
		} else if (char === '\n' && heredocs.length > 0) {
			lose('unknown');
		}

		index += 1;
	};

	const stepHeredocBody = (frame: HeredocBodyFrame): void => {
		const char = code.charAt(index);

		if (code.charAt(index - 1) === '\n') {
			const lineEnd = lineEndOf(code, index);

			if (isDelimiterLine(frame.heredoc, code.slice(index, lineEnd))) {
				markRange(index, lineEnd + 1, 'heredoc');
				index = lineEnd + 1;
				frames.pop();
				wordStart = true;
				startHeredocBodies();

				return;
			}

			if (startsWithDelimiter(frame.heredoc, code.slice(index, lineEnd))) {
				lose('unknown');
			}
		}

		if (char === '\\') {
			// a line continuation in the body: whether the joined line may end it is read differently by shells
			if (code.charAt(index + 1) === '\n') {
				lose('unknown');
			}

			markAt(index + 1, 'escaped');
			index += 2;

			return;
		}

		if (char === '$' && pushDollar(true)) {
			return;
		}

		if (char === '`') {
			frames.push({ kind: 'backticks' });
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

	////

	while (index < code.length && lost === undefined) {
		const frame = frames.at(-1) ?? root;

		if (nextOffset < sortedOffsets.length && sortedOffsets[nextOffset] <= index) {
			markAt(index, valueContextOf(frames, frame));
		}

		// `$(…)` or backticks in a heredoc body over several lines: the delimiter line is looked for line by line
		if (code.charAt(index) === '\n' && frame.kind !== 'heredoc-body' && frames.some(({ kind }) => kind === 'heredoc-body')) {
			lose('unknown');
		}

		if (frame.kind === 'code') {
			stepCode(frame);
		} else if (frame.kind === 'comment') {
			stepComment();
		} else if (frame.kind === 'backticks') {
			stepBackticks();
		} else if (frame.kind === 'heredoc-body') {
			stepHeredocBody(frame);
		} else {
			stepQuotes(frame);
		}
	}

	markRange(0, Number.POSITIVE_INFINITY, lost ?? 'unknown');

	// Code that ends inside quotes, a test, `$(…)` or a heredoc body was read differently from what the shell does
	// somewhere before: no accepted offset is known.
	if (lost === undefined && !frames.every((frame) => mayStayOpen(frame, root))) {
		contexts.forEach((context, offset) => {
			if (isSafe(context)) {
				contexts.set(offset, 'unknown');
			}
		});
	}

	// a test whose end was not seen: how its values are read is not known; `[` and `test` end with the code
	frames.forEach((frame) => {
		if (frame.kind === 'code' && frame.test?.command !== undefined) {
			closeTest(frame.test);
		} else if (frame.kind === 'code' && frame.test !== undefined) {
			frame.test.pending.forEach((offset) => {
				contexts.set(offset, lost ?? 'unknown');
			});
		}
	});

	return contexts;
};

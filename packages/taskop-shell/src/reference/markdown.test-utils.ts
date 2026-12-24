// A copy of this file lives in `taskop-operations/src/reference/`: the packages share no test helpers at runtime.

// The reference is published with the package: English only, and no section signs (references to internal notes).
const UnpublishablePatterns: readonly RegExp[] = [new RegExp(String.fromCodePoint(0xa7)), /\p{Script=Cyrillic}+/u];

/** A fenced block; the fence grows when the text holds one itself. */
export const codeBlock = (text: string, language = ''): string => {
	const fence = text.includes('```') ? '````' : '```';

	return `${fence}${language}\n${text}\n${fence}`;
};

/** The lines of a long text cut to `maxLines` and each line to `maxWidth`, with a note of what was left out. */
export const truncateText = (text: string, maxLines: number, maxWidth: number): string => {
	const lines = text.replace(/\n$/, '').split('\n');
	const shown = lines
		.slice(0, maxLines)
		.map((line) => (line.length > maxWidth ? `${line.slice(0, maxWidth)}…` : line));
	const hidden = lines.length - shown.length;

	return hidden > 0 ? [...shown, `… (${hidden} more lines)`].join('\n') : shown.join('\n');
};

/** Inline code; a value with a backtick gets the longer delimiter Markdown needs. */
export const inlineCode = (text: string): string => (text.includes('`') ? `\`\` ${text} \`\`` : `\`${text}\``);

/** One line of a table cell: line breaks and pipes would break the row. */
export const tableCell = (text: string): string => text.replaceAll(/\s*\n\s*/g, ' ').replaceAll('|', String.raw`\|`);

/** Names in the order of their UTF-16 code units: the same on every machine, unlike a locale-aware comparison. */
export const compareNames = (left: string, right: string): number => {
	if (left === right) {
		return 0;
	}

	return left < right ? -1 : 1;
};

/** The anchors GitHub gives headings: lowercase, punctuation dropped, a repeated one numbered in document order. */
export class HeadingSlugger {
	private readonly used = new Map<string, number>();

	public slug(heading: string): string {
		const base = heading
			.toLowerCase()
			.replaceAll(/[^\p{L}\p{N}\s_-]/gu, '')
			.replaceAll(/\s/g, '-');
		const count = this.used.get(base) ?? 0;

		this.used.set(base, count + 1);

		return count === 0 ? base : `${base}-${count}`;
	}
}

/** What a generated text holds that must not be published: section signs, Cyrillic text. */
export const findUnpublishableText = (text: string): string[] =>
	UnpublishablePatterns.flatMap((pattern) => {
		const match = pattern.exec(text);

		return match ? [match[0]] : [];
	});

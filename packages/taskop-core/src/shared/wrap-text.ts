// Breaks at spaces to fit `width` characters; a word longer than the width is cut. `undefined` — no limit
// (output to a file or a pipe keeps one line per paragraph).
export const wrapText = (text: string, width: number | undefined): string[] => {
	if (width === undefined || text.length <= width) {
		return [text];
	}

	const limit = Math.max(width, 1);
	const cut = (word: string): string[] =>
		Array.from({ length: Math.ceil(word.length / limit) }, (_, index) => word.slice(index * limit, (index + 1) * limit));
	const words = text.split(' ').flatMap((word) => (word.length <= limit ? [word] : cut(word)));

	return words.reduce<string[]>((lines, word) => {
		const last = lines.at(-1);

		if (last !== undefined && last.length + 1 + word.length <= limit) {
			return [...lines.slice(0, -1), `${last} ${word}`];
		}

		return [...lines, word];
	}, []);
};

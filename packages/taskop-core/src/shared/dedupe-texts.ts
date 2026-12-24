import type { CodedText } from 'taskop-shell/errors';

/** Drops repeated texts, the first one stays: one mistake found by several rules, or a `--var` error of every host. */
export const dedupeTexts = <Text extends CodedText>(texts: readonly Text[]): Text[] => {
	const seen = new Set<string>();

	return texts.filter((text) => {
		// the params of one code are built in the same field order, so equal texts give equal keys
		const key = JSON.stringify(text);

		if (seen.has(key)) {
			return false;
		}

		seen.add(key);

		return true;
	});
};

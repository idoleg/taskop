/**
 * Cuts text to one line of `maxLength` with `…`.
 * Control characters become spaces: a tab is drawn up to 8 columns wide, so a line measured by its length
 * would wrap, and the spinner can't clear a wrapped line with `\r`.
 */
export const truncate = (text: string, maxLength: number): string => {
	const singleLine = text.replaceAll(/\p{Cc}+/gu, ' ');

	return singleLine.length > maxLength ? `${singleLine.slice(0, maxLength - 1)}…` : singleLine;
};

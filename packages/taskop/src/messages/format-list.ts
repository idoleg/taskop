/** Names in backticks, comma-separated: hosts, tasks, keys. */
export const formatNames = (names: readonly string[]): string => names.map((name) => `\`${name}\``).join(', ');

/** Where a parser of a command ran: `df on web1: `, `df locally: `, or nothing outside of `invoke`. */
export const formatOutputPlace = (command: string | undefined, hostName: string | undefined): string => {
	if (command === undefined) {
		return '';
	}

	return hostName === undefined ? `${command} locally: ` : `${command} on ${hostName}: `;
};

const Units = ['B', 'KB', 'MB', 'GB', 'TB'];

// The largest unit with at least 1 of it: `512 B`, `1.5 KB`, `936.5 MB`, `1.0 GB`. A value that rounds to 1024
// goes to the next unit, so there is no `1024.0 KB`.
export const formatBytes = (bytes: number): string => {
	const exponent = Math.min(Math.floor(Math.log(Math.max(bytes, 1)) / Math.log(1024)), Units.length - 1);
	const value = bytes / 1024 ** exponent;

	if (exponent === 0) {
		return `${bytes} B`;
	}

	return Number(value.toFixed(1)) >= 1024 && exponent < Units.length - 1
		? `${(value / 1024).toFixed(1)} ${Units[exponent + 1]}`
		: `${value.toFixed(1)} ${Units[exponent]}`;
};

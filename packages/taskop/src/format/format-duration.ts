/** A duration for people: `340ms`, `4.1s`, `1m 12s`. */
export const formatDuration = (durationMs: number): string => {
	if (durationMs < 1000) {
		return `${Math.floor(durationMs)}ms`;
	}

	if (durationMs < 60_000) {
		return `${(Math.floor(durationMs / 100) / 10).toFixed(1)}s`;
	}

	const totalSeconds = Math.floor(durationMs / 1000);

	return `${Math.floor(totalSeconds / 60)}m ${totalSeconds % 60}s`;
};

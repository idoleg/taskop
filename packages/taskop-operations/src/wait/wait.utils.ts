export const attemptsFor = (timeoutMs: number, intervalMs: number): number => (
	Math.max(1, Math.ceil(timeoutMs / Math.max(intervalMs, 1)))
);

import { CoreError } from './core-error.ts';

const UnitMilliseconds: Record<string, number> = {
	ms: 1,
	s: 1000,
	m: 60_000,
	h: 3_600_000,
};

const DurationPattern = /^(\d+(?:\.\d+)?)(ms|s|m|h)$/;

export type Duration = number | string;

// '5m', '30s', '1.5h', '250ms' or milliseconds as a number
export const parseDuration = (duration: Duration): number => {
	if (typeof duration === 'number') {
		if (!Number.isFinite(duration) || duration < 0) {
			throw new CoreError('core.duration.invalid', { value: String(duration) });
		}

		return duration;
	}

	const match = DurationPattern.exec(duration.trim());

	if (!match) {
		throw new CoreError('core.duration.invalid', { value: duration });
	}

	return Number(match[1]) * UnitMilliseconds[match[2]];
};

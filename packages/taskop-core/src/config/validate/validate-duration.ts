import { parseDuration } from '../../shared/index.ts';

import type { CoreIssue, Duration } from '../../shared/index.ts';

type DurationField = Extract<CoreIssue, { code: 'core.config.invalid-duration' }>['params']['field'];

export const validateDuration = (duration: Duration | undefined, field: DurationField, hostName?: string): CoreIssue[] => {
	if (duration === undefined) {
		return [];
	}

	try {
		parseDuration(duration);

		return [];
	} catch {
		return [{ code: 'core.config.invalid-duration', params: { field, hostName, value: String(duration) } }];
	}
};

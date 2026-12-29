import { describe, expect, it } from 'vitest';

import { buildRsyncArguments, parseItemizedChanges } from './sync.ts';

describe('buildRsyncArguments', () => {
	it('copies the contents of a directory locally', () => {
		expect(buildRsyncArguments('/from', { destination: '/to' })).toEqual(['-az', '--itemize-changes', '--', '/from/', '/to/']);
	});

	it('adds --delete, --dry-run and excludes only when asked', () => {
		expect(buildRsyncArguments('/from/', { destination: '/to' }, { delete: true, dryRun: true, exclude: ['*.tmp', '.git'] })).toEqual([
			'-az',
			'--itemize-changes',
			'--delete',
			'--dry-run',
			'--exclude', '*.tmp',
			'--exclude', '.git',
			'--',
			'/from/',
			'/to/',
		]);
	});
});

describe('parseItemizedChanges', () => {
	it('keeps non-empty lines', () => {
		expect(parseItemizedChanges('<f+++++++++ dump.sql\n\ncd+++++++++ dir/\n')).toEqual(['<f+++++++++ dump.sql', 'cd+++++++++ dir/']);
		expect(parseItemizedChanges('')).toEqual([]);
	});
});

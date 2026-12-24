import { describe, expect, it } from 'vitest';

import { createTestContext } from '../../runner/testing/context.fake.ts';

import { localPath } from './local-path.ts';

describe('localPath', () => {
	it('a relative path is relative to the directory of taskop.config.ts, wherever it comes from', () => {
		const { ctx } = createTestContext({ rootDirectory: '/home/me/infrastructure' });

		expect(localPath(ctx, 'local/backups')).toBe('/home/me/infrastructure/local/backups');
		expect(localPath(ctx, '../dumps')).toBe('/home/me/dumps');
	});

	it('an absolute path stays as it is', () => {
		const { ctx } = createTestContext({ kind: 'run', rootDirectory: '/home/me/infrastructure' });

		expect(localPath(ctx, '/Volumes/backup/dumps')).toBe('/Volumes/backup/dumps');
	});
});

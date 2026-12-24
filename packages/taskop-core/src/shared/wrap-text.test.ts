import { describe, expect, it } from 'vitest';

import { wrapText } from './wrap-text.ts';

describe('wrapText', () => {
	it('keeps the text as it is without a width or when it fits', () => {
		expect(wrapText('hosts: web1, edge', undefined)).toEqual(['hosts: web1, edge']);
		expect(wrapText('hosts: web1', 20)).toEqual(['hosts: web1']);
	});

	it('breaks at spaces', () => {
		expect(wrapText('Upgrade the packages (dist-upgrade) and the base utilities', 20)).toEqual([
			'Upgrade the packages',
			'(dist-upgrade) and',
			'the base utilities',
		]);
	});

	it('cuts a word longer than the width', () => {
		expect(wrapText('a /etc/docker/daemon.json b', 10)).toEqual(['a', '/etc/docke', 'r/daemon.j', 'son b']);
	});
});

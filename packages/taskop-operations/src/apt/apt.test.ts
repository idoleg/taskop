import { createTestContext } from 'taskop-core/testing';
import { describe, expect, it } from 'vitest';

import { apt } from './apt.operation.ts';
import { renderSources } from './repository/repository.utils.ts';

// what the operations send in every state: the snapshot tests of the methods

describe('apt.repository', () => {
	const docker = {
		name: 'docker',
		keyUrl: 'https://download.docker.com/linux/debian/gpg',
		source: { uris: 'https://download.docker.com/linux/debian', suites: 'bookworm', components: 'stable', architectures: 'arm64' },
	};

	it('renders a deb822 source signed by the key', () => {
		expect(renderSources(docker)).toBe([
			'Types: deb',
			'URIs: https://download.docker.com/linux/debian',
			'Suites: bookworm',
			'Components: stable',
			'Architectures: arm64',
			'Signed-By: /etc/apt/keyrings/docker.asc',
			'',
		].join('\n'));
	});

	it('rejects a name that is not a file name', async () => {
		const { ctx } = createTestContext();

		await expect(apt(ctx).repository({ ...docker, name: '../docker' })).rejects.toMatchObject({
			code: 'operations.apt.invalid-repository-name',
			details: { name: '../docker' },
		});
	});
});

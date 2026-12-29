import { execFileSync } from 'node:child_process';

import { describe, expect, it } from 'vitest';

import { toScript } from '../../shell/index.ts';
import { fixture } from '../../testing.ts';

import { useradd, usermod, userState } from './user.ts';

const output = (stdout: string): { stdout: string; stderr: string; exitCode: number } => ({ stdout, stderr: '', exitCode: 0 });

describe('userState', () => {
	it('the account and the supplementary groups, without the primary one', () => {
		expect(userState.parse(output(fixture('user/state/existing')), 'deploy')).toEqual({
			name: 'deploy',
			uid: 1000,
			gid: 1001,
			home: '/home/deploy',
			shell: '/bin/bash',
			primaryGroup: 'deploy',
			groups: ['sudo', 'docker'],
		});
	});

	it('a user with many groups and a GECOS field', () => {
		const user = userState.parse(output(fixture('user/state/many-groups')), 'deploy');

		expect(user).toMatchObject({ home: '/home/deploy', shell: '/bin/bash', primaryGroup: 'deploy' });
		expect(user?.groups).toContain('docker');
	});

	it('a missing user is no output and exit code 0 under set -e', () => {
		const script = `set -euo pipefail; ${toScript(userState.build('taskop-no-such-user'))}`;
		const stdout = execFileSync('bash', ['-c', script], { encoding: 'utf8' });

		expect(stdout).toBe('');
		expect(userState.parse(output(fixture('user/state/missing')), 'no-such-user')).toBeNull();
	});
});

describe('useradd and usermod', () => {
	it('only the given options', () => {
		expect(useradd.build({ name: 'deploy' }).text).toBe('useradd --create-home -- deploy');
		expect(useradd.build({ name: 'deploy', shell: '/bin/bash', groups: ['sudo', 'docker'] }).text)
			.toBe('useradd --create-home --shell /bin/bash --groups sudo,docker -- deploy');
		expect(usermod.build({ name: 'deploy', groups: [] }).text).toBe(`usermod --groups '' -- deploy`);
		expect(usermod.build({ name: 'deploy', shell: '/bin/zsh' }).text).toBe('usermod --shell /bin/zsh -- deploy');
	});
});

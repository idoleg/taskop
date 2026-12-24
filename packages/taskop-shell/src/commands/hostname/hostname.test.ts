import { describe, expect, it } from 'vitest';

import { fixture } from '../../testing.ts';

import { hostname } from './hostname.ts';

const output = (stdout: string): { stdout: string; stderr: string; exitCode: number } => ({ stdout, stderr: '', exitCode: 0 });

describe('hostname', () => {
	it('the running name and the one of /etc/hostname', () => {
		expect(hostname.parse(output(fixture('hostname/default')))).toEqual({ running: 'taskop-fixtures', configured: 'taskop-fixtures' });
		expect(hostname.parse(output('web1\ncloud-vm-1234\n'))).toEqual({ running: 'web1', configured: 'cloud-vm-1234' });
	});

	it('no /etc/hostname', () => {
		expect(hostname.parse(output('web1\n'))).toEqual({ running: 'web1', configured: null });
	});
});

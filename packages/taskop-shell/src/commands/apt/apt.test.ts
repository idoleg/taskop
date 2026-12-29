import { describe, expect, it } from 'vitest';

import { fixture } from '../../testing.ts';

import { aptUpdateAge, aptUpgradeSimulation, dpkgQueryInstalled } from './apt.ts';

const output = (stdout: string, exitCode = 0): { stdout: string; stderr: string; exitCode: number } => ({ stdout, stderr: '', exitCode });

describe('dpkgQueryInstalled', () => {
	it('asks for the status of every package, an unknown one is not an error', () => {
		expect(dpkgQueryInstalled.build(['ufw', 'fail2ban']).text)
			.toBe(`dpkg-query -W -f='\${Package} \${db:Status-Status}\\n' -- ufw fail2ban 2>/dev/null`);
		expect(dpkgQueryInstalled.exitCodes).toEqual([0, 1]);
	});

	it('only the installed ones: an unknown package is missing from the output', () => {
		expect(dpkgQueryInstalled.parse(output(fixture('dpkg-query/installed-and-unknown'), 1), []))
			.toEqual(['docker-ce', 'openssh-server']);
	});

	it('from a host', () => {
		expect(dpkgQueryInstalled.parse(output(fixture('dpkg-query/installed-and-absent'), 1), [])).toEqual(['docker-ce', 'ufw']);
	});

	it('`config-files` is not installed, the architecture is cut off', () => {
		expect(dpkgQueryInstalled.parse(output('ufw installed\nfail2ban config-files\ncurl:amd64 installed\n'), []))
			.toEqual(['ufw', 'curl']);
	});
});

describe('aptUpdateAge', () => {
	it('the age of the last update', () => {
		expect(aptUpdateAge.parse(output(fixture('apt/update-age.two-hours')))).toBe(7_200_000);
		expect(aptUpdateAge.parse(output(fixture('apt/update-age.fresh')))).toBe(4000);
	});

	it('without a stamp the lists are as old as the epoch', () => {
		expect(aptUpdateAge.parse(output(fixture('apt/update-age.missing-stamp')))).toBeGreaterThan(7_200_000);
		expect(aptUpdateAge.parse(output(''))).toBe(Number.POSITIVE_INFINITY);
	});
});

describe('aptUpgradeSimulation', () => {
	it('the packages to upgrade', () => {
		expect(aptUpgradeSimulation.parse(output(fixture('apt/upgrade-simulation.upgrade')), 'upgrade')).toEqual(['tzdata']);
		expect(aptUpgradeSimulation.parse(output(fixture('apt/upgrade-simulation.nothing')), 'dist-upgrade')).toEqual([]);
	});

	it('several repositories, versions with `~` and `:`', () => {
		expect(aptUpgradeSimulation.parse(output(fixture('apt/upgrade-simulation.several-repositories')), 'upgrade')).toHaveLength(11);
	});
});

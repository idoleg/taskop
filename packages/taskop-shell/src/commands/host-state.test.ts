import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { OutputFormatError } from '../output/index.ts';
import { toScript } from '../shell/index.ts';
import { fixture } from '../testing.ts';

import { ProgramNotFound } from './command.constants.ts';
import { df } from './df/index.ts';
import { needrestartKernel } from './needrestart/index.ts';
import { opensslCertificate } from './openssl/index.ts';
import { procLoad, procUptime } from './proc/index.ts';
import { readFile } from './read-file/index.ts';
import { rebootRequiredFile } from './reboot/index.ts';
import { ss } from './ss/index.ts';

// The commands that read the state of a host: `probe` of `taskop-operations` and `rebootStatus` of the core.

const output = (stdout: string, exitCode = 0): { stdout: string; stderr: string; exitCode: number } => ({ stdout, stderr: '', exitCode });

const GiB = 1024 ** 3;

const parseDf = (stdout: string): ReturnType<typeof df.parse> => df.parse(output(stdout), '/');

describe('ss', () => {
	it('the address without brackets and the interface', () => {
		const stdout = [
			'LISTEN 0      4096         0.0.0.0:2222      0.0.0.0:*',
			'LISTEN 0      4096            [::]:2222         [::]:*',
			'LISTEN 0      4096   127.0.0.53%lo:53        0.0.0.0:*',
			'LISTEN 0      511                *:80              *:*',
			'',
		].join('\n');

		expect(ss.parse(output(stdout))).toEqual([
			{ address: '0.0.0.0', port: 2222 },
			{ address: '::', port: 2222 },
			{ address: '127.0.0.53', port: 53 },
			{ address: '*', port: 80 },
		]);
	});

	it('the output of hosts', () => {
		expect(ss.parse(output(fixture('ss/sshd-and-docker')))).toEqual([
			{ address: '127.0.0.1', port: 8080 },
			{ address: '0.0.0.0', port: 22 },
			{ address: '::', port: 22 },
		]);
		expect(ss.parse(output(fixture('ss/resolved-stub')))).toContainEqual({ address: '127.0.0.53', port: 53 });
		expect(ss.parse(output(fixture('ss/all-interfaces')))).toHaveLength(5);
	});

	it('needs ss on the host; a changed format is an error', () => {
		expect(ss.programs).toEqual(['ss']);
		expect(() => ss.parse(output('LISTEN 0 4096 nowhere 0.0.0.0:*\n')))
			.toThrow(expect.objectContaining({ code: 'shell.output.missing-port', details: { line: 1 } }));
	});
});

describe('df', () => {
	it('bytes of the filesystem', () => {
		expect(parseDf(`1B-blocks Used Avail\n${30 * GiB} ${12 * GiB} ${18 * GiB}\n`))
			.toEqual({ totalBytes: 30 * GiB, usedBytes: 12 * GiB, availableBytes: 18 * GiB });
	});

	it('an SD card and a virtual disk', () => {
		expect(parseDf(fixture('df/sd-card')).totalBytes).toBe(14_779_158_528);
		expect(parseDf(fixture('df/vm-disk')).usedBytes).toBe(11_001_888_768);
		expect(parseDf(fixture('df/root')).availableBytes).toBe(412_956_442_624);
	});

	it('no numbers is an error', () => {
		expect(() => parseDf('1B-blocks Used Avail\n')).toThrow(OutputFormatError);
		expect(() => parseDf('1B-blocks Used Avail\n- - -\n'))
			.toThrow(expect.objectContaining({ code: 'shell.output.not-number', details: { field: 'size' } }));
	});
});

describe('proc', () => {
	it('uptime: whole seconds since the boot, the moment of the boot by the clock of the host', () => {
		expect(procUptime.parse(output('350735.47 1384955.81\n1798761600\n'))).toEqual({
			seconds: 350_735,
			bootedAt: new Date((1_798_761_600 - 350_735) * 1000),
		});
		expect(procUptime.parse(output(fixture('proc/uptime.days'))).seconds).toBe(354_520);
		expect(procUptime.parse(output(fixture('proc/uptime.default'))).seconds).toBeGreaterThan(0);
	});

	it('load: the averages and the memory available of the total', () => {
		expect(procLoad.parse(output('0.52 0.58 4.75 1/345 12345\nMemTotal:        8000000 kB\nMemAvailable:     600000 kB\n'))).toEqual({
			average: { one: 0.52, five: 0.58, fifteen: 4.75 },
			memory: { totalBytes: 8_000_000 * 1024, availableBytes: 600_000 * 1024, availablePercent: 7.5 },
		});
		expect(procLoad.parse(output(fixture('proc/load.idle'))).memory.totalBytes).toBe(927_380 * 1024);
		expect(procLoad.parse(output(fixture('proc/load.default'))).average.one).toBe(1.65);
	});

	it('a missing line is an error', () => {
		expect(() => procUptime.parse(output('350735.47 1384955.81\n')))
			.toThrow(expect.objectContaining({ details: { field: 'date +%s' } }));
		expect(() => procLoad.parse(output('0.1 0.2 0.3 1/2 3\nMemTotal: 1000 kB\n')))
			.toThrow(expect.objectContaining({ code: 'shell.output.not-number', details: { field: 'MemAvailable' } }));
	});
});

describe('rebootRequiredFile', () => {
	it('the mark and the packages without repeats', () => {
		expect(rebootRequiredFile.parse(output(fixture('reboot/required-file/required'))))
			.toEqual({ required: true, packages: ['linux-image-arm64', 'libc6'] });
		expect(rebootRequiredFile.parse(output(fixture('reboot/required-file/flag-only')))).toEqual({ required: true, packages: [] });
		expect(rebootRequiredFile.parse(output(fixture('reboot/required-file/not-required')))).toEqual({ required: false, packages: [] });
	});

	it('no mark line is an error', () => {
		expect(() => rebootRequiredFile.parse(output(''))).toThrow(expect.objectContaining({ code: 'shell.output.no-reboot-mark' }));
	});
});

describe('needrestartKernel', () => {
	it('a newer version is installed', () => {
		expect(needrestartKernel.parse(output(fixture('needrestart/kernel.version-upgrade'))))
			.toEqual({ status: 'version-upgrade', running: '7.0.14-linuxkit', expected: '7.1.2-linuxkit' });
	});

	it('needrestart could not tell; without needrestart — null', () => {
		expect(needrestartKernel.parse(output(fixture('needrestart/kernel.unknown'))))
			.toEqual({ status: 'unknown', running: '7.0.14-linuxkit', expected: null });
		expect(needrestartKernel.parse(output('', ProgramNotFound))).toBeNull();
	});
});

describe('readFile', () => {
	it('the text as it is; no file — null, an empty file — an empty string', () => {
		expect(readFile.parse(output(fixture('read-file/reboot-reasons')), '/run/taskop-reboot-reasons'))
			.toBe('sshd config\nconfig.txt: disable-wifi\n');
		expect(readFile.parse(output('', 2), '/run/taskop-reboot-reasons')).toBeNull();
		expect(readFile.parse(output(''), '/run/taskop-reboot-reasons')).toBe('');
	});

	it('through bash: a missing file and a directory are not files, the path stays one argument', () => {
		const directory = mkdtempSync(path.join(tmpdir(), 'taskop-read-file-'));
		const run = (target: string): { status: number | null; stdout: string } => {
			const result = spawnSync('bash', ['-c', toScript(readFile.build(target))], { encoding: 'utf8' });

			return { status: result.status, stdout: result.stdout };
		};

		try {
			writeFileSync(path.join(directory, 'a b.txt'), 'one\n');

			expect(run(path.join(directory, 'a b.txt'))).toEqual({ status: 0, stdout: 'one\n' });
			expect(run(path.join(directory, 'missing')).status).toBe(2);
			expect(run(directory).status).toBe(2);
		} finally {
			rmSync(directory, { recursive: true, force: true });
		}
	});
});

describe('opensslCertificate', () => {
	it('unix seconds → a date; nothing — no certificate', () => {
		expect(opensslCertificate.parse(output('1798761600\n'), { port: 443 })).toEqual({ expiresAt: new Date('2027-01-01T00:00:00Z') });
		expect(opensslCertificate.parse(output(fixture('openssl/certificate.valid')), { port: 443 })?.expiresAt).toBeInstanceOf(Date);
		expect(opensslCertificate.parse(output(fixture('openssl/certificate.no-listener')), { port: 443 })).toBeUndefined();
	});

	it('connects to the host by its name by default', () => {
		expect(opensslCertificate.build({ port: 443, host: 'example.com' }).text)
			.toContain('-connect example.com:443 -servername example.com');
		expect(opensslCertificate.programs).toEqual(['openssl']);
	});
});

describe('the scripts are valid bash', () => {
	it.each([
		['rebootRequiredFile', toScript(rebootRequiredFile.build())],
		['readFile', toScript(readFile.build('/etc/hostname'))],
		['opensslCertificate', toScript(opensslCertificate.build({ port: 443, host: 'example.com' }))],
	])('%s', (_, script) => {
		expect(() => execFileSync('bash', ['-n', '-c', script])).not.toThrow();
	});
});

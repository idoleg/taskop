import { describe, expect, it } from 'vitest';

import { fixture } from '../../testing.ts';

import { ProgramNotFound } from '../command.constants.ts';

import { ufwDefaults, ufwShowAdded, ufwStatus } from './ufw-read.ts';

const output = (stdout: string, exitCode = 0): { stdout: string; stderr: string; exitCode: number } => ({ stdout, stderr: '', exitCode });

describe('ufwShowAdded', () => {
	it('the rules of a host', () => {
		const { rules, unmanaged } = ufwShowAdded.parse(output(fixture('ufw/show-added/rules')));

		expect(rules.map(({ port, proto, from }) => ({ port, proto, from }))).toEqual([
			{ port: '2222', proto: 'tcp', from: undefined },
			{ port: '80', proto: undefined, from: undefined },
			{ port: '5432', proto: 'tcp', from: '10.0.0.0/8' },
			{ port: '51900', proto: 'udp', from: '192.168.0.0/24' },
		]);
		expect(unmanaged).toEqual([]);
	});

	it('rules with a protocol, from a host', () => {
		expect(ufwShowAdded.parse(output(fixture('ufw/show-added/allow-rules'))).rules.map(({ port }) => port))
			.toEqual(['2222', '80', '443', '10060', '51000']);
	});

	it('no rules', () => {
		expect(ufwShowAdded.parse(output(fixture('ufw/show-added/none')))).toEqual({ rules: [], unmanaged: [] });
	});

	it('allow rules in any notation; everything else is unmanaged and kept as printed', () => {
		const parsed = ufwShowAdded.parse(output([
			'Added user rules (see \'ufw status\' for running firewall):',
			'ufw allow 2222/tcp',
			'ufw allow proto udp to any port 51900 from any',
			'ufw allow OpenSSH',
			'ufw limit 22/tcp',
			'ufw allow in on wg0 to any port 53',
			'ufw allow 443/tcp comment \'https\'',
			'',
		].join('\n')));

		expect(parsed.rules.map(({ port, proto, from }) => ({ port, proto, from }))).toEqual([
			{ port: '2222', proto: 'tcp', from: undefined },
			{ port: '51900', proto: 'udp', from: undefined },
		]);
		expect(parsed.rules[1].arguments).toEqual(['allow', 'proto', 'udp', 'to', 'any', 'port', '51900', 'from', 'any']);
		expect(parsed.unmanaged).toEqual([
			'ufw allow OpenSSH',
			'ufw limit 22/tcp',
			'ufw allow in on wg0 to any port 53',
			'ufw allow 443/tcp comment \'https\'',
		]);
	});
});

describe('ufwDefaults', () => {
	it('the policies of /etc/default/ufw', () => {
		expect(ufwDefaults.parse(output(fixture('ufw/defaults.default')))).toEqual({ incoming: 'deny', outgoing: 'allow' });
		expect(ufwDefaults.parse(output(fixture('ufw/defaults.drop-accept')))).toEqual({ incoming: 'deny', outgoing: 'allow' });
		expect(ufwDefaults.parse(output('DEFAULT_INPUT_POLICY="REJECT"\n'))).toEqual({ incoming: 'reject', outgoing: undefined });
	});

	it('no file — no policies', () => {
		expect(ufwDefaults.parse(output('', 2))).toEqual({ incoming: undefined, outgoing: undefined });
	});
});

describe('ufwStatus', () => {
	it('active or not', () => {
		expect(ufwStatus.parse(output(fixture('ufw/status/active')))).toBe(true);
		expect(ufwStatus.parse(output(fixture('ufw/status/active-with-v6')))).toBe(true);
		expect(ufwStatus.parse(output(fixture('ufw/status/inactive')))).toBe(false);
	});

	it('without ufw — not active', () => {
		expect(ufwStatus.parse(output('', ProgramNotFound))).toBe(false);
	});
});

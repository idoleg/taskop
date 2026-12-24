import { ufwShowAdded } from 'taskop-shell';
import type { AddedRules } from 'taskop-shell';
import { describe, expect, it } from 'vitest';

import { allowRuleArguments, hasAllowRule, planUfwRules } from './ufw.utils.ts';

const AddedRuleLines = [
	'Added user rules (see \'ufw status\' for running firewall):',
	'ufw allow 2222/tcp',
	'ufw allow 80',
	'ufw allow from 192.168.1.0/24 to any port 5432 proto tcp',
	'',
].join('\n');

const parseAddedRules = (stdout: string): AddedRules => ufwShowAdded.parse({ stdout, stderr: '', exitCode: 0 });

describe('ufw rules', () => {
	it('builds the rule the way `ufw show added` prints it', () => {
		expect(allowRuleArguments({ port: 2222, proto: 'tcp' })).toEqual(['2222/tcp']);
		expect(allowRuleArguments({ port: 80 })).toEqual(['80']);
		expect(allowRuleArguments({ port: 5432, proto: 'tcp', from: '192.168.1.0/24' }))
			.toEqual(['from', '192.168.1.0/24', 'to', 'any', 'port', '5432', 'proto', 'tcp']);
	});

	it('finds rules in another notation, the protocol still matters', () => {
		const current = parseAddedRules(AddedRuleLines);

		expect(hasAllowRule(current, { port: '2222', proto: 'tcp' })).toBe(true);
		expect(hasAllowRule(current, { port: 2222 })).toBe(false);
		expect(hasAllowRule(current, { port: 5432, proto: 'tcp', from: '192.168.1.0/24' })).toBe(true);
	});
});

describe('planUfwRules', () => {
	const current = parseAddedRules(`${AddedRuleLines}ufw allow 6000:6100/tcp\n`);

	it('adds missing rules, deletes extra ones, keeps those opening the port of the connection', () => {
		// 443 twice: one rule
		const desired = [
			{ port: 2222, proto: 'tcp' as const },
			{ port: 443, proto: 'tcp' as const },
			{ port: '443', proto: 'tcp' as const },
		];

		expect(planUfwRules(current, desired, 6022)).toEqual({
			add: [['443/tcp']],
			remove: [['allow', '80'], ['allow', 'from', '192.168.1.0/24', 'to', 'any', 'port', '5432', 'proto', 'tcp']],
			protected: [['allow', '6000:6100/tcp']],
		});
	});

	it('the rule of the connection port is replaced when a described rule opens the port', () => {
		const sshAnyProtocol = parseAddedRules('ufw allow 2222\nufw allow 2222/udp\n');

		expect(planUfwRules(sshAnyProtocol, [{ port: 2222, proto: 'tcp' }], 2222)).toEqual({
			add: [['2222/tcp']],
			remove: [['allow', '2222'], ['allow', '2222/udp']],
			protected: [],
		});
	});

	it('a described rule only from one address or only for udp does not count: the rule of the connection port stays', () => {
		const ssh = parseAddedRules('ufw allow 2222/tcp\n');

		expect(planUfwRules(ssh, [{ port: 2222, proto: 'tcp', from: '10.0.0.0/8' }], 2222).protected).toEqual([['allow', '2222/tcp']]);
		expect(planUfwRules(ssh, [{ port: 2222, proto: 'udp' }], 2222).protected).toEqual([['allow', '2222/tcp']]);
	});

	it('nothing to do when the rules match', () => {
		const rules = [
			{ port: 2222, proto: 'tcp' as const },
			{ port: '80' },
			{ port: 5432, proto: 'tcp' as const, from: '192.168.1.0/24' },
		];

		expect(planUfwRules(parseAddedRules(AddedRuleLines), rules, 2222)).toEqual({ add: [], remove: [], protected: [] });
	});
});

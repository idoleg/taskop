import { describe, expect, it } from 'vitest';

import { renderSysctlConfig } from './set.utils.ts';

const Ipv6 = {
	name: '90-disable-ipv6',
	comment: 'managed by taskop',
	values: { 'net.ipv6.conf.all.disable_ipv6': 1, 'net.ipv6.conf.default.disable_ipv6': 1 },
};

const Ipv6Config = '# managed by taskop\nnet.ipv6.conf.all.disable_ipv6 = 1\nnet.ipv6.conf.default.disable_ipv6 = 1\n';

describe('renderSysctlConfig', () => {
	it('one `key = value` per line in the given order, the comment on top', () => {
		expect(renderSysctlConfig(Ipv6)).toBe(Ipv6Config);
		expect(renderSysctlConfig({ name: '10-swap', values: { 'vm.swappiness': 10 } })).toBe('vm.swappiness = 10\n');
	});

	it('fails on a name outside /etc/sysctl.d, bad keys, empty values and newlines', () => {
		expect(() => renderSysctlConfig({ name: '../passwd', values: { 'vm.swappiness': 1 } }))
			.toThrow(expect.objectContaining({ code: 'operations.sysctl.invalid-file-name', details: { name: '../passwd' } }));
		expect(() => renderSysctlConfig({ name: 'x', values: { 'vm swappiness': 1 } }))
			.toThrow(expect.objectContaining({ code: 'operations.sysctl.invalid-keys', details: { name: 'x', keys: ['vm swappiness'] } }));
		expect(() => renderSysctlConfig({ name: 'x', values: {} }))
			.toThrow(expect.objectContaining({ code: 'operations.sysctl.empty-values', details: { name: 'x' } }));
		expect(() => renderSysctlConfig({ name: 'x', values: { 'vm.swappiness': '1\nkernel.x = 2' } })).toThrow(expect.objectContaining({
			code: 'operations.sysctl.multiline',
			details: { name: 'x', keys: ['vm.swappiness'], comment: false },
		}));
	});
});

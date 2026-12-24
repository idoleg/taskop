import { createFakeTransport } from 'taskop-core/testing';
import type { FakeTransport } from 'taskop-core/testing';
import { ufwDefaults, ufwShowAdded, ufwStatus } from 'taskop-shell';
import { fixture, matches } from 'taskop-shell/testing';

import type { UfwRulesOptions } from './ufw.types.ts';

// what `ufw/show-added/rules` describes
export const DescribedRules: UfwRulesOptions = {
	rules: [
		{ port: 2222, proto: 'tcp' },
		{ port: 80 },
		{ port: 5432, proto: 'tcp', from: '10.0.0.0/8' },
		{ port: 51900, proto: 'udp', from: '192.168.0.0/24' },
	],
	defaults: { incoming: 'deny', outgoing: 'allow' },
};

export const ChangedRules: UfwRulesOptions = {
	rules: [{ port: 2222, proto: 'tcp' }, { port: 443, proto: 'tcp' }],
	defaults: { incoming: 'deny', outgoing: 'deny' },
};

// The rules of `ufw/show-added/<addedRules>` and the defaults DROP/ACCEPT: `rules`, `allow` and `drift` read them.
export const rulesHost = (addedRules = 'rules'): FakeTransport => createFakeTransport()
	.on(matches(ufwShowAdded), { stdout: fixture(`ufw/show-added/${addedRules}`) })
	.on(matches(ufwDefaults), { stdout: fixture('ufw/defaults.drop-accept') });

export const statusHost = (state: 'active' | 'inactive'): FakeTransport =>
	createFakeTransport().on(matches(ufwStatus), { stdout: fixture(`ufw/status/${state}`) });

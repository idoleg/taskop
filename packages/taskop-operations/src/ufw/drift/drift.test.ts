import { createFakeTransport, createTestContext } from 'taskop-core/testing';
import { describe, expect, it } from 'vitest';

import { ufw } from '../ufw.operation.ts';

describe('ufw.drift', () => {
	it('what rules would change, unmanaged rules apart, without changing anything', async () => {
		const addedRules = [
			'Added user rules (see \'ufw status\' for running firewall):',
			'ufw allow 2222/tcp',
			'ufw allow 80',
			'ufw allow from 192.168.1.0/24 to any port 5432 proto tcp',
			'ufw limit 2200/tcp',
			'',
		].join('\n');
		const transport = createFakeTransport()
			.on('show added', { stdout: addedRules })
			.on('DEFAULT_', { stdout: 'DEFAULT_INPUT_POLICY="ACCEPT"\nDEFAULT_OUTPUT_POLICY="ACCEPT"\n' });
		const { ctx } = createTestContext({ transport });

		const drift = await ufw(ctx).drift({
			rules: [{ port: 2222, proto: 'tcp' }, { port: 443, proto: 'tcp' }],
			defaults: { incoming: 'deny', outgoing: 'allow' },
		});

		expect(drift).toEqual({
			missing: ['ufw allow 443/tcp'],
			extra: ['ufw allow 80', 'ufw allow from 192.168.1.0/24 to any port 5432 proto tcp'],
			defaults: [{ direction: 'incoming', actual: 'allow', expected: 'deny' }],
			unmanaged: ['ufw limit 2200/tcp'],
		});
		expect(transport.calls.every((call) => call.kind === 'exec')).toBe(true);
		expect(transport.scripts().some((script) => /^ufw (allow|delete|default)/.test(script))).toBe(false);
	});
});

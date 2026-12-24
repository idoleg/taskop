import { rawShell } from '../../shell/index.ts';

import { outputNumber } from '../command.utils.ts';
import { defineCommand } from '../define-command.ts';

import type { CertificateAddress, CertificateExpiry } from './openssl.types.ts';

/**
 * When the TLS certificate on a port expires; `undefined` — no TLS on the port, or no answer in 10 seconds.
 * `openssl` prints the date as `Jan  1 00:00:00 2027 GMT`, which GNU date on the host turns into unix seconds.
 */
export const opensslCertificate = defineCommand({
	name: 'openssl certificate',
	readOnly: true,
	programs: ['openssl'],
	signature: 'end=$(timeout 10 openssl',
	build: ({
		port,
		host = '127.0.0.1',
		serverName = host,
	}: CertificateAddress) => rawShell`
end=$(timeout 10 openssl s_client -connect ${host}:${port} -servername ${serverName} </dev/null 2>/dev/null \
	| openssl x509 -noout -enddate 2>/dev/null | cut -d= -f2) || true
if [ -n "$end" ]; then date -u -d "$end" +%s; fi`,
	parse: ({ stdout }): CertificateExpiry | undefined => (
		stdout.trim() === '' ? undefined : { expiresAt: new Date(outputNumber(stdout.trim(), 'notAfter') * 1000) }
	),
});

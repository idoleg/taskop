import { createFakeTransport } from 'taskop-core/testing';
import type { FakeTransport } from 'taskop-core/testing';
import { df, opensslCertificate, procLoad, procUptime, ss, systemctlFailed, systemctlShow } from 'taskop-shell';
import { fixture, matches } from 'taskop-shell/testing';

// A host that answers every probe with real output.
export const probedHost = (): FakeTransport => createFakeTransport()
	.on(matches(ss), { stdout: fixture('ss/sshd-and-docker') })
	.on(matches(systemctlShow), { stdout: fixture('systemctl/show/units-mixed') })
	.on(matches(systemctlFailed), { stdout: fixture('systemctl/failed.one-failed') })
	.on(matches(df), { stdout: fixture('df/vm-disk') })
	.on(matches(procUptime), { stdout: fixture('proc/uptime.default') })
	.on(matches(procLoad), { stdout: fixture('proc/load.default') })
	.on(matches(opensslCertificate), { stdout: fixture('openssl/certificate.valid') });

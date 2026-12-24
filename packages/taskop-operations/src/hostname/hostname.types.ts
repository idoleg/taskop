import type { StepResult } from 'taskop-core';

export interface HostnameApi {
	/**
	 * The running hostname and /etc/hostname, both by `hostnamectl`. A single label (RFC 1123), not a domain name;
	 * /etc/hosts is not touched.
	 * @example
	 * await hostname(ctx).set('web-1');
	 */
	set: (name: string) => Promise<StepResult>;
}

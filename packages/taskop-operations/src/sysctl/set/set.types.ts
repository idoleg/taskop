export type SysctlValue = number | string;

export interface SysctlSetOptions {
	// file name without `.conf`: '90-disable-ipv6' → /etc/sysctl.d/90-disable-ipv6.conf
	readonly name: string;
	// 'net.ipv6.conf.all.disable_ipv6' → 1; the order is kept in the file
	readonly values: Readonly<Record<string, SysctlValue>>;
	// the first line of the file, after `# `
	readonly comment?: string;
}

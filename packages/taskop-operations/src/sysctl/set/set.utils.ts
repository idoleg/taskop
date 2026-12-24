import { OperationError } from '../../shared/index.ts';

import type { SysctlSetOptions } from './set.types.ts';

const SysctlDirectory = '/etc/sysctl.d';

// A slash in the name would write outside /etc/sysctl.d.
const FileNamePattern = /^[\w.-]+$/;

// Keys use dots or slashes as separators; `*` is a glob that systemd-sysctl understands.
const KeyPattern = /^-?[\w.*/-]+$/;

export const sysctlPath = (name: string): string => `${SysctlDirectory}/${name}.conf`;

export const renderSysctlConfig = ({ name, values, comment }: SysctlSetOptions): string => {
	if (!FileNamePattern.test(name)) {
		throw new OperationError('operations.sysctl.invalid-file-name', { name });
	}

	const entries = Object.entries(values);

	if (entries.length === 0) {
		throw new OperationError('operations.sysctl.empty-values', { name });
	}

	const invalidKeys = entries
		.map(([key]) => key)
		.filter((key) => !KeyPattern.test(key));

	if (invalidKeys.length > 0) {
		throw new OperationError('operations.sysctl.invalid-keys', { name, keys: invalidKeys });
	}

	const multiline = entries
		.filter(([, value]) => /[\r\n]/.test(String(value)))
		.map(([key]) => key);
	const multilineComment = comment !== undefined && /[\r\n]/.test(comment);

	if (multiline.length > 0 || multilineComment) {
		throw new OperationError('operations.sysctl.multiline', { name, keys: multiline, comment: multilineComment });
	}

	return [
		...(comment === undefined ? [] : [`# ${comment}`]),
		...entries.map(([key, value]) => `${key} = ${value}`),
		'',
	].join('\n');
};

import { parseRows } from '../../output/index.ts';
import { rawShell } from '../../shell/index.ts';

import { defineCommand } from '../define-command.ts';

/** The names of the units in the `failed` state: `zabbix-agent.service`. */
export const systemctlFailed = defineCommand({
	name: 'systemctl --failed',
	readOnly: true,
	build: () => rawShell`systemctl --failed --no-legend --plain`,
	// `zabbix-agent.service loaded failed failed Zabbix Agent`
	parse: ({ stdout }): string[] => (
		parseRows(stdout, ['unit', 'load', 'active', 'sub', 'description'], { separator: 'whitespace' })
			.map(({ unit }) => unit)
	),
});

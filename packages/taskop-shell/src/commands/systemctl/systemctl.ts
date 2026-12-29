import { joinCommands, rawShell } from '../../shell/index.ts';

import { defineCommand } from '../define-command.ts';

import type { SystemctlAction } from './systemctl.types.ts';

/**
 * Changes units: `enable`, `start`, `mask`, … in the given order, the first failed one stops the rest.
 * `now` — `enable`, `disable` and `mask` also start or stop the unit.
 */
export const systemctl = defineCommand({
	name: 'systemctl',
	readOnly: false,
	build: (actions: readonly SystemctlAction[]) => joinCommands(actions.map(({ verb, unit, now = false }) => (
		now ? rawShell`systemctl ${verb} --now -- ${unit}` : rawShell`systemctl ${verb} -- ${unit}`
	))),
});

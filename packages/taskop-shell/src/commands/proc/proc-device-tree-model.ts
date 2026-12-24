import { rawShell } from '../../shell/index.ts';

import { singleValue } from '../command.utils.ts';
import { defineCommand } from '../define-command.ts';

const NoDeviceTree = 1;

/** The model of the board from the device tree: `Raspberry Pi 4 Model B Rev 1.1`; `null` without one (a VPS). */
export const procDeviceTreeModel = defineCommand({
	name: 'device-tree model',
	readOnly: true,
	signature: String.raw`tr -d '\0' < /proc/device-tree/model`,
	exitCodes: [0, NoDeviceTree],
	// the value ends with NUL
	build: () => rawShell`tr -d '\\0' < /proc/device-tree/model`,
	parse: ({ stdout, exitCode }) => (exitCode === NoDeviceTree ? null : singleValue(stdout, exitCode)),
});

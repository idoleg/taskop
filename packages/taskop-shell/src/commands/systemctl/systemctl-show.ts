import { knownValue, OutputFormatError, parseKeyValueBlocks } from '../../output/index.ts';
import { rawShell } from '../../shell/index.ts';

import { defineCommand } from '../define-command.ts';

import type { UnitActiveState, UnitFileState, UnitState } from './systemctl.types.ts';

const ActiveStates: readonly Exclude<UnitActiveState, 'unknown'>[] = [
	'activating',
	'active',
	'deactivating',
	'failed',
	'inactive',
	'maintenance',
	'refreshing',
	'reloading',
];

const UnitFileStates: readonly Exclude<UnitFileState, 'none' | 'unknown'>[] = [
	'alias',
	'bad',
	'disabled',
	'enabled',
	'enabled-runtime',
	'generated',
	'indirect',
	'linked',
	'linked-runtime',
	'masked',
	'masked-runtime',
	'static',
	'transient',
];

const readUnitFileState = (value: string): UnitFileState => (value === '' ? 'none' : knownValue(value, UnitFileStates));

/**
 * The state of units, in the order of the names. An unknown unit is not an error: systemd gives it a block too,
 * `inactive` without a unit file (`none`). Without systemd on the host the command fails.
 */
export const systemctlShow = defineCommand({
	name: 'systemctl show',
	readOnly: true,
	build: (units: readonly string[]) => rawShell`systemctl show -p Id,UnitFileState,ActiveState,SubState -- ${units}`,
	parse: ({ stdout }, units): UnitState[] => {
		const blocks = parseKeyValueBlocks(stdout);

		if (blocks.length !== units.length) {
			throw new OutputFormatError('shell.output.unit-blocks', { blocks: blocks.length, units: units.length });
		}

		return blocks.map((block, index) => ({
			name: units[index],
			id: block.get('Id') ?? '',
			unitFileState: readUnitFileState(block.get('UnitFileState') ?? ''),
			activeState: knownValue(block.get('ActiveState') ?? '', ActiveStates),
			subState: block.get('SubState') ?? '',
		}));
	},
});

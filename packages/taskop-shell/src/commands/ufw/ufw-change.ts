import { rawShell } from '../../shell/index.ts';

import { defineCommand } from '../define-command.ts';

import type { UfwDefaultOptions } from './ufw.types.ts';

/** Adds an `allow` rule; its arguments are those `ufw show added` prints after `ufw allow`. */
export const ufwAllow = defineCommand({
	name: 'ufw allow',
	readOnly: false,
	build: (ruleArguments: readonly string[]) => rawShell`ufw allow ${ruleArguments}`,
});

/** Deletes a rule; its arguments are those `ufw show added` prints after `ufw`. */
export const ufwDelete = defineCommand({
	name: 'ufw delete',
	readOnly: false,
	build: (ruleArguments: readonly string[]) => rawShell`ufw delete ${ruleArguments}`,
});

/** Sets the default policy of one direction: `ufw default deny incoming`. */
export const ufwDefault = defineCommand({
	name: 'ufw default',
	readOnly: false,
	build: ({ policy, direction }: UfwDefaultOptions) => rawShell`ufw default ${policy} ${direction}`,
});

/** `--force`: without it ufw asks whether the ssh connection may be dropped. */
export const ufwEnable = defineCommand({
	name: 'ufw --force enable',
	readOnly: false,
	build: () => rawShell`ufw --force enable`,
});

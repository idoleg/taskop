import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { toScript } from '../../shell/index.ts';

import { rebootMarked } from './reboot-mark.ts';
import { RebootRequiredPath } from './reboot.constants.ts';

describe('rebootMarked through bash', () => {
	let directory = '';
	let markPath = '';
	let reasonsPath = '';

	// the mark lives in /run: the script is run with it moved into a temporary directory
	const exitCodeOf = (reason?: string): number | null => {
		const script = toScript(rebootMarked.build({ reasonsPath, reason })).replaceAll(RebootRequiredPath, markPath);

		return spawnSync('bash', ['-c', `set -euo pipefail; ${script}`], { encoding: 'utf8' }).status;
	};

	beforeEach(() => {
		directory = mkdtempSync(path.join(os.tmpdir(), 'reboot-marked-'));
		markPath = path.join(directory, 'reboot-required');
		reasonsPath = path.join(directory, 'reasons');
	});

	afterEach(() => {
		rmSync(directory, { recursive: true, force: true });
	});

	it('a mark of a package without our reasons file: marked, but not for a reason', () => {
		writeFileSync(markPath, '');

		expect(exitCodeOf()).toBe(0);
		expect(exitCodeOf('eeprom')).toBe(1);
	});

	it('a mark with reasons: only the listed reason, as a whole line', () => {
		writeFileSync(markPath, '');
		writeFileSync(reasonsPath, 'docker daemon.json\neeprom\n');

		expect(exitCodeOf('eeprom')).toBe(0);
		expect(exitCodeOf('docker')).toBe(1);
	});

	it('no mark: not marked, whatever the reasons file says', () => {
		writeFileSync(reasonsPath, 'eeprom\n');

		expect(exitCodeOf()).toBe(1);
		expect(exitCodeOf('eeprom')).toBe(1);
	});
});

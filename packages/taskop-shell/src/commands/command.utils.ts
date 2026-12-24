import { OutputFormatError } from '../output/index.ts';

import { ProgramNotFound } from './command.constants.ts';
import type { PasswdEntry } from './invoking-user/invoking-user.types.ts';

// `what` names the field, never the value: the output may hold secrets.
export const outputNumber = (value: string | undefined, what: string): number => {
	const number = Number(value);

	if (value === undefined || value.trim() === '' || !Number.isFinite(number)) {
		throw new OutputFormatError('shell.output.not-number', { field: what });
	}

	return number;
};

// `deploy:x:1000:1000:Raspberry Pi OS:/home/deploy:/bin/bash`
export const parsePasswdEntry = (line: string): PasswdEntry => {
	const fields = line.split(':');

	if (fields.length !== 7) {
		throw new OutputFormatError('shell.output.passwd-fields', { fields: fields.length });
	}

	const [name, , uid, gid, , home, shell] = fields;

	return { name, uid: outputNumber(uid, 'uid'), gid: outputNumber(gid, 'gid'), home, shell };
};

// A command that prints one value: the output without the line break; `null` without the program or the value.
export const singleValue = (stdout: string, exitCode: number): string | null => {
	const value = stdout.trim();

	return exitCode === ProgramNotFound || value === '' ? null : value;
};

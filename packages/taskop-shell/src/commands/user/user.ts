import { OutputFormatError, parseKeyValue } from '../../output/index.ts';
import { rawShell } from '../../shell/index.ts';

import { parsePasswdEntry } from '../command.utils.ts';
import { defineCommand } from '../define-command.ts';

import type { UserAccount, UseraddOptions, UsermodOptions } from './user.types.ts';

const words = (text: string | undefined): string[] => (text ?? '').split(' ').filter((word) => word !== '');

/** A user's account and groups; `null` — no such user. */
export const userState = defineCommand({
	name: 'user state',
	readOnly: true,
	signature: 'entry="$(getent passwd',
	build: (name: string) => rawShell`entry="$(getent passwd -- ${name})" || exit 0
printf 'passwd=%s\\n' "$entry"
printf 'group=%s\\n' "$(id -gn -- ${name})"
printf 'groups=%s\\n' "$(id -Gn -- ${name})"`,
	parse: ({ stdout }): UserAccount | null => {
		if (stdout.trim() === '') {
			return null;
		}

		const values = parseKeyValue(stdout);
		const passwd = values.get('passwd');
		const primaryGroup = values.get('group');

		if (passwd === undefined || primaryGroup === undefined || primaryGroup === '') {
			throw new OutputFormatError('shell.output.no-passwd-or-group', {});
		}

		return {
			...parsePasswdEntry(passwd),
			primaryGroup,
			groups: words(values.get('groups')).filter((group) => group !== primaryGroup),
		};
	},
});

const groupsArguments = (groups: readonly string[] | undefined): string[] => (
	groups === undefined ? [] : ['--groups', groups.join(',')]
);

/** Creates a user with its home directory. */
export const useradd = defineCommand({
	name: 'useradd',
	readOnly: false,
	build: ({ name, shell, groups }: UseraddOptions) => rawShell`useradd ${[
		'--create-home',
		...(shell === undefined ? [] : ['--shell', shell]),
		...(groups === undefined || groups.length === 0 ? [] : groupsArguments(groups)),
	]} -- ${name}`,
});

/** Changes a user: `groups` replaces every supplementary group, an empty list removes them all. */
export const usermod = defineCommand({
	name: 'usermod',
	readOnly: false,
	build: ({ name, shell, groups }: UsermodOptions) => rawShell`usermod ${[
		...groupsArguments(groups),
		...(shell === undefined ? [] : ['--shell', shell]),
	]} -- ${name}`,
});

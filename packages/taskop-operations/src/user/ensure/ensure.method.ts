import path from 'node:path';

import { ensure, invoke, maxStatus } from 'taskop-core';
import type { ChangeContext, StepResult } from 'taskop-core';
import { useradd, usermod, userState } from 'taskop-shell';

import { file } from '../../file/index.ts';

import type { UserState } from '../user.types.ts';

import type { UserEnsureOptions } from './ensure.types.ts';
import { assertAuthorizedKeys, assertUserName, plannedUserState, renderAuthorizedKeys, sameGroups } from './ensure.utils.ts';

const readUserState = async (ctx: ChangeContext, name: string): Promise<undefined | UserState> =>
	(await invoke(ctx, userState, name, { quiet: true })) ?? undefined;

const ensureAuthorizedKeys = async (ctx: ChangeContext, name: string, state: UserState, keys: readonly string[]): Promise<StepResult[]> => {
	const owner = `${name}:${state.primaryGroup}`;
	const sshDirectory = path.posix.join(state.home, '.ssh');

	return [
		await file(ctx).directory({ path: sshDirectory, mode: '0700', owner }),
		await file(ctx).content({
			path: path.posix.join(sshDirectory, 'authorized_keys'),
			content: renderAuthorizedKeys(keys),
			mode: '0600',
			owner,
		}),
	];
};

export const userEnsure = async (ctx: ChangeContext, { name, groups, shell, authorizedKeys }: UserEnsureOptions): Promise<StepResult> => {
	assertUserName(name);

	if (authorizedKeys !== undefined) {
		assertAuthorizedKeys(authorizedKeys);
	}

	let state: undefined | UserState;

	const created = await ensure(ctx, {
		name: `user ${name}`,
		check: async () => {
			state = await readUserState(ctx, name);

			return state !== undefined;
		},
		apply: async () => {
			await invoke(ctx, useradd, { name, shell, groups });
			state = await readUserState(ctx, name);
		},
	});
	const current = state ?? plannedUserState(name, { shell, groups });
	const steps = [created];

	if (groups !== undefined) {
		steps.push(await ensure(ctx, {
			name: `user ${name}: groups ${groups.join(', ') || '—'}`,
			check: async () => Promise.resolve(sameGroups(current.groups, groups)),
			apply: async () => {
				await invoke(ctx, usermod, { name, groups });
			},
		}));
	}

	if (shell !== undefined) {
		steps.push(await ensure(ctx, {
			name: `user ${name}: shell ${shell}`,
			check: async () => Promise.resolve(current.shell === shell),
			apply: async () => {
				await invoke(ctx, usermod, { name, shell });
			},
		}));
	}

	if (authorizedKeys !== undefined) {
		steps.push(...await ensureAuthorizedKeys(ctx, name, current, authorizedKeys));
	}

	const status = maxStatus(steps.map((step) => step.status));

	return { status, changed: status === 'changed' };
};

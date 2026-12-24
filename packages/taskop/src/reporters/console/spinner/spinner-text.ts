import type { RunState } from 'taskop-core/client';

import { formatDuration, NoHostLabel } from '../../../format/index.ts';
import { cliText } from '../../../messages/index.ts';

import type { SpinnerLine } from './spinner.types.ts';

// `[web1]`, `[local]` without a host; the console paints it in the color of the host, like its lines
export type PaintOwner = (hostName: string | undefined) => string;

const plainOwner: PaintOwner = (hostName) => `[${hostName ?? NoHostLabel}]`;

const findActivity = (state: RunState, owner: PaintOwner): SpinnerLine | undefined => {
	const host = state.hosts.find((item) => item.status === 'running');
	const task = host?.tasks.find((item) => item.status === 'running');
	const deferred = host?.deferred.find((item) => item.status === 'running');

	if (host && task) {
		return { owner: owner(host.name), text: `${task.id}${host.rebooting ? ` · ${cliText('cli.spinner.rebooting')}` : ''}` };
	}

	if (host && deferred) {
		return { owner: owner(host.name), text: `deferred ${deferred.name}` };
	}

	const connecting = state.hosts.find((item) => item.connection === 'connecting');

	if (connecting) {
		return { owner: owner(connecting.name), text: cliText('cli.spinner.connecting') };
	}

	const preflight = state.preflight.find((item) => item.status === 'running');

	return preflight ? { text: `preflight ${preflight.checkName}` } : undefined;
};

/** What runs right now, with a live timer for a long command; nothing while a question is asked. */
export const spinnerText = (state: RunState, now: number, owner: PaintOwner = plainOwner): SpinnerLine | undefined => {
	if (state.phase !== 'running' || state.pendingInteraction) {
		return undefined;
	}

	const activity = findActivity(state, owner);
	const command = state.activeCommands.at(-1);

	if (!command) {
		return activity;
	}

	const elapsedMs = now - command.startedAt;
	const timer = elapsedMs >= 1000 ? ` ${formatDuration(elapsedMs)}` : '';
	const commandText = `${command.name ?? `$ ${command.command}`}${timer}`;

	// a command outside of a host is not a part of what the host is doing: it takes the line alone
	if (!activity || command.hostName === undefined) {
		return { owner: owner(command.hostName), text: commandText };
	}

	return { ...activity, text: `${activity.text} · ${commandText}` };
};

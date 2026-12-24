import { isCancel, multiselect } from '@clack/prompts';
import type { HostChoice } from 'taskop-core/client';

import { cliText } from '../../messages/index.ts';

// `undefined` — the question was cancelled
export type ChooseHosts = (choice: HostChoice) => Promise<readonly string[] | undefined>;

/** Asks in the terminal where to run tasks with `hosts: chooseFrom(…)`: they run only where the user chose explicitly. */
export const chooseHosts: ChooseHosts = async ({ taskIds, hostNames }) => {
	const answer = await multiselect<string>({
		message: cliText('cli.prompt.choose-hosts', { taskIds }),
		options: hostNames.map((hostName) => ({ value: hostName, label: hostName })),
		required: true,
	});

	return isCancel(answer) ? undefined : answer;
};

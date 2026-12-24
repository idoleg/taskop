import { OutputFormatError, parseRows } from '../../output/index.ts';
import { rawShell } from '../../shell/index.ts';

import { defineCommand } from '../define-command.ts';

import type { ListeningSocket } from './ss.types.ts';

// `0.0.0.0:22`, `[::]:22`, `127.0.0.53%lo:53`, `*:80`: the port is after the last `:`
const readLocalAddress = (local: string, line: number): ListeningSocket => {
	const separator = local.lastIndexOf(':');
	const port = Number(local.slice(separator + 1));

	if (separator === -1 || !Number.isInteger(port) || port <= 0) {
		throw new OutputFormatError('shell.output.missing-port', { line });
	}

	return { address: local.slice(0, separator).replace(/^\[(.*)\]$/, '$1').replace(/%.*$/, ''), port };
};

/** TCP sockets in LISTEN. */
export const ss = defineCommand({
	name: 'ss',
	readOnly: true,
	programs: ['ss'],
	build: () => rawShell`ss -H -ltn`,
	// `LISTEN 0 4096 0.0.0.0:22 0.0.0.0:*`
	parse: ({ stdout }): ListeningSocket[] => (
		parseRows(stdout, ['state', 'receiveQueue', 'sendQueue', 'local', 'peer'], { separator: 'whitespace' })
			.map(({ local }, index) => readLocalAddress(local, index + 1))
	),
});

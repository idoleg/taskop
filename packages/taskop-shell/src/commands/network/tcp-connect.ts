import { rawShell } from '../../shell/index.ts';

import { defineCommand } from '../define-command.ts';

export interface TcpConnectOptions {
	readonly host: string;
	readonly port: number;
}

const Refused = 1;
const TimedOut = 124;

// Host and port go in as arguments of the inner bash: put into its script, they would be code there.
const ConnectScript = 'exec 3<>"/dev/tcp/$1/$2"';

/** Whether a TCP port accepts a connection from the host. bash's /dev/tcp needs no extra tools; `timeout` bounds a hanging connect. */
export const tcpConnect = defineCommand({
	name: 'tcp connect',
	readOnly: true,
	signature: 'timeout 3 bash',
	exitCodes: [0, Refused, TimedOut],
	build: ({ host, port }: TcpConnectOptions) => rawShell`timeout 3 bash -c ${ConnectScript} bash ${host} ${port}`,
	parse: ({ exitCode }): boolean => exitCode === 0,
});

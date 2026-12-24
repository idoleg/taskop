import { formatEndpoint } from 'taskop-core/client';
import type { HostConnectedEvent, HostFailedEvent, HostReconnectedEvent } from 'taskop-core/client';

import { cliText } from '../../../../messages/index.ts';

import { StepIndent } from '../../console-reporter.constants.ts';

import type { RenderContext, RenderHandlers } from '../render-handlers.types.ts';

type HostHandlers = Pick<
	RenderHandlers,
	| 'host.connected'
	| 'host.connecting'
	| 'host.failed'
	| 'host.finished'
	| 'host.rebooted'
	| 'host.rebooting'
	| 'host.reconnected'
>;

// «already open» — kept by an earlier run (`keepConnections`): `connected via bastion, new connection (bastion: already open)`
const describeConnected = ({ keptConnection, jumpHosts = [] }: HostConnectedEvent): string => {
	const connection = cliText('cli.host.connection', { kept: keptConnection ?? false });

	if (jumpHosts.length === 0) {
		return cliText('cli.host.connected', { connection });
	}

	const names = jumpHosts
		.map(({ name }) => name)
		.join(' → ');
	const jumps = jumpHosts
		.map(({ name, keptConnection: kept }) => cliText('cli.host.jump-connection', { name, kept: kept ?? false }))
		.join(', ');

	return cliText('cli.host.connected-via', { names, connection, jumps });
};

const formatFailed = (event: HostFailedEvent, {
	theme,
	colors,
	line,
	errorLines,
}: RenderContext): string[] => {
	const failed = `${theme.symbol('failed')} ${colors.red(cliText('cli.host.connect-failed'))}`;

	return [
		line(event.hostName, `${failed}  ${theme.duration(event.durationMs)}`),
		...errorLines(event.hostName, event.error),
	];
};

// a fallback is a warning: the bootstrap connection is gone before a task moved the host off it
const formatReconnected = ({
	hostName,
	from,
	to,
	reason,
}: HostReconnectedEvent, { colors, line }: RenderContext): string[] => {
	const moved = cliText('cli.host.regular-connection', { endpoint: formatEndpoint(to) });

	if (reason === 'fallback') {
		const warning = cliText('cli.host.not-answering', { endpoint: formatEndpoint(from), moved });

		return [line(hostName, colors.yellow(`${StepIndent}⚠ ${warning}`))];
	}

	return [line(hostName, `${StepIndent}⇄ ${moved}`)];
};

export const hostHandlers: HostHandlers = {
	'host.connecting': ({ hostName, connection }, { colors, line, verbose }) => {
		if (!verbose) {
			return [];
		}

		const jumpHost = connection.jumpHostName ? connection.jumpHostName : undefined;
		const connecting = cliText('cli.host.connecting', { endpoint: formatEndpoint(connection), jumpHost });

		return [line(hostName, colors.dim(connecting))];
	},

	'host.connected': (event, { theme, colors, line }) => [
		line(event.hostName, `${colors.dim(describeConnected(event))}  ${theme.duration(event.durationMs)}`),
	],

	'host.failed': formatFailed,

	'host.rebooting': (event, { colors, line }) => [
		line(event.hostName, colors.yellow(`${StepIndent}⟳ ${cliText('cli.host.rebooting', { reasons: event.reasons })}`)),
	],

	'host.rebooted': (event, { theme, line }) => [
		line(event.hostName, `${StepIndent}⟳ ${cliText('cli.host.rebooted')}  ${theme.duration(event.downtimeMs)}`),
	],

	'host.reconnected': formatReconnected,

	'host.finished': (event, { theme, colors, line }) => [
		line(event.hostName, `${colors.bold('■')} ${theme.status(event.status)}  ${theme.duration(event.durationMs)}`),
	],
};

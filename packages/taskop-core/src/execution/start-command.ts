import type { RunServices } from '../context/index.ts';
import type { CommandStopReason, CommandStream } from '../services/index.ts';

export interface CommandStart {
	readonly stepId: number | undefined;
	// already the text shown in logs
	readonly command: string;
	readonly name?: string;
	readonly readOnly: boolean;
	readonly quiet?: boolean;
	readonly unescaped?: boolean;
	readonly condition?: boolean;
	// the script went to `bash -s` through stdin: it holds a local secret
	readonly viaStdin?: boolean;
}

export interface StartedCommand {
	output: (stream: CommandStream, line: string, quiet: boolean) => void;
	finish: (exitCode: number | null, reason?: CommandStopReason) => void;
}

// `command.started` now, `command.output` and `command.finished` with the duration later: one shape for commands and rsync.
export const startCommand = ({ events, clock }: RunServices, start: CommandStart): StartedCommand => {
	const commandId = events.nextCommandId();
	const startedAt = clock.monotonic();

	events.emit({
		type: 'command.started',
		commandId,
		stepId: start.stepId,
		command: start.command,
		...(start.name === undefined ? {} : { name: start.name }),
		readOnly: start.readOnly,
		...(start.quiet ? { quiet: true } : {}),
		transmittedViaStdin: start.viaStdin ?? false,
		...(start.unescaped ? { unescaped: true } : {}),
		...(start.condition ? { condition: true } : {}),
	});

	return {
		output: (stream, line, quiet) => events.emit({ type: 'command.output', commandId, stream, line, quiet }),
		finish: (exitCode, reason) =>
			events.emit({
				type: 'command.finished',
				commandId,
				exitCode,
				...(reason ? { reason } : {}),
				durationMs: clock.monotonic() - startedAt,
			}),
	};
};

import type { CliCommand } from './define-command.ts';
import { disconnectCommand } from './disconnect/disconnect-command.ts';
import { execCommand } from './exec/exec-command.ts';
import { factsCommand } from './facts/facts-command.ts';
import { listCommand } from './list/list-command.ts';
import { runCommand } from './run/run-command.ts';
import { varsCommand } from './vars/vars-command.ts';

// in the order of the help
export const Commands: readonly CliCommand[] = [listCommand, runCommand, execCommand, factsCommand, varsCommand, disconnectCommand];

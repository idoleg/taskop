import type { Command } from 'taskop-shell';

import type { ChangeContext, HostContext } from '../../context/index.ts';
import type { CommandOptions, StepResult } from '../../execution/index.ts';

/** What depends on the call and not on the command. */
export interface InvokeOptions extends Pick<CommandOptions, 'env' | 'input' | 'quiet' | 'timeout'> {
	// `'local'` — on the machine running `taskop`, the host of the context by default
	readonly where?: 'local' | 'remote';
}

// Only a changing command can be ignored or skipped: a reading one has to give `Result`, and a failure has none.
export interface ChangeInvokeOptions extends InvokeOptions, Pick<CommandOptions, 'creates'> {
	readonly ignoreErrors?: boolean;
}

/**
 * `executed: false` — skipped by `--check` or `creates`, or failed with `ignoreErrors` (`ignored: true`).
 * The status is that of the command as a step: an operation can return the outcome as its `StepResult`.
 */
export type InvokeOutcome<Result> = StepResult & (
	| { readonly executed: false }
	| { readonly executed: true; readonly result: Result }
);

/** A reading command works in preflight too, a changing one needs a context that may change a host. */
export type InvokeContext<ReadOnly extends boolean> = [ReadOnly] extends [true] ? HostContext : ChangeContext;

export type InvokeOptionsOf<ReadOnly extends boolean> = [ReadOnly] extends [true] ? InvokeOptions : ChangeInvokeOptions;

/** A reading command always runs and gives `Result`, a changing one says whether it ran. */
export type InvokeResult<Result, ReadOnly extends boolean> = [ReadOnly] extends [true] ? Result : InvokeOutcome<Result>;

export type InvokeArguments<Args, ReadOnly extends boolean> = [Args] extends [void]
	? [args?: undefined, options?: InvokeOptionsOf<ReadOnly>]
	: [args: Args, options?: InvokeOptionsOf<ReadOnly>];

// The context, the arguments and the result depend on the command through conditional types, which TypeScript can't
// match against one implementation: the signature is declared here, and `invoke` is cast to it once.
export type Invoke = <Args, Result, const ReadOnly extends boolean>(
	ctx: InvokeContext<ReadOnly>,
	command: Command<Args, Result, ReadOnly>,
	...rest: InvokeArguments<Args, ReadOnly>
) => Promise<InvokeResult<Result, ReadOnly>>;

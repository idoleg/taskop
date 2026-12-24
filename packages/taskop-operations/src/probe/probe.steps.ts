import type { InvokeOptions } from 'taskop-core';

// The commands of the probes are read-only, so a probe also works in preflight and in `--check`;
// the task decides what to log.
export const Quietly: InvokeOptions = { quiet: true };

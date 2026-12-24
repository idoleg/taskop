import type { TaskopText } from 'taskop-shell/errors';

import type { StepResult } from '../../execution/index.ts';
import type { Duration } from '../../shared/index.ts';

export interface RebootOptions {
	// how long to wait for the host to come back; '5m' by default
	readonly timeout?: Duration;
	// how often to try connecting; '5s' by default
	readonly interval?: Duration;
	// how long systemd may take to finish booting after the host answers; '2m' by default
	readonly bootTimeout?: Duration;
}

export interface RebootApi {
	// marks that the host needs a reboot until it reboots; the reason is only shown in the question and the log
	require: (reason?: string) => Promise<StepResult>;
	// reboots only when it is required: `ok` without a question otherwise; `skipped` when the reboot was declined
	ifRequired: (options?: RebootOptions) => Promise<StepResult>;
	now: (options?: RebootOptions) => Promise<StepResult>;
}

export interface RebootStatus {
	readonly required: boolean;
	// packages from `/run/reboot-required.pkgs`, reasons of `reboot(ctx).require`, `KernelReason`; without repeats
	readonly reasons: readonly TaskopText[];
}

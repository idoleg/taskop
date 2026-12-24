import type { StepResult } from '../../execution/index.ts';
import type { ConnectionKind } from '../../services/index.ts';
import type { Duration } from '../../shared/index.ts';

export interface UseRegularOptions {
	// how long the regular connection may take to answer: sshd may just have restarted; '30s' by default
	readonly timeout?: Duration;
	// between the probes; '2s' by default
	readonly interval?: Duration;
}

export interface ConnectionApi {
	// where the commands of the host go now: 'bootstrap' — over `ctx.host.bootstrapConnection`, until `useRegular`
	// or a fallback moves them; always 'regular' without `--bootstrap`
	current: () => ConnectionKind;
	// in a `--bootstrap` run: probes the regular connection and moves the commands of the host to it; `ok` when they
	// already go over it (no `--bootstrap`, a fallback or an earlier call); throws when it doesn't answer, and the
	// commands stay on the bootstrap connection
	useRegular: (options?: UseRegularOptions) => Promise<StepResult>;
}

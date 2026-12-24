import { ensure, invoke } from 'taskop-core';
import type { ChangeContext, StepResult } from 'taskop-core';
import { aptGetInstall, dpkgQueryInstalled } from 'taskop-shell';

export const aptPackages = async (ctx: ChangeContext, names: readonly string[]): Promise<StepResult> => {
	let missing: string[] = [];

	return ensure(ctx, {
		name: `apt packages: ${names.join(', ')}`,
		check: async () => {
			const installed = new Set(await invoke(ctx, dpkgQueryInstalled, names, { quiet: true }));

			missing = names.filter((name) => !installed.has(name));

			return missing.length === 0;
		},
		apply: async () => {
			await invoke(ctx, aptGetInstall, missing);
		},
	});
};

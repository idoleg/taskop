import { ensure, invoke, maxStatus } from 'taskop-core';
import type { ChangeContext, StepResult } from 'taskop-core';
import { curlDownload, fileNotEmpty } from 'taskop-shell';

import { file } from '../../file/index.ts';

import { aptUpdate } from '../update/update.method.ts';

import type { AptRepositoryOptions } from './repository.types.ts';
import { assertRepositoryName, keyringPath, renderSources, sourcesPath } from './repository.utils.ts';

export const aptRepository = async (ctx: ChangeContext, { name, keyUrl, source }: AptRepositoryOptions): Promise<StepResult> => {
	assertRepositoryName(name);

	const key = await ensure(ctx, {
		name: `apt key ${name}`,
		// not just present: a key downloaded in full
		check: async () => invoke(ctx, fileNotEmpty, keyringPath(name), { quiet: true }),
		apply: async () => {
			await invoke(ctx, curlDownload, { url: keyUrl, path: keyringPath(name) });
		},
	});
	const sources = await file(ctx).content({ path: sourcesPath(name), content: renderSources({ name, source }), mode: '0644' });
	const status = maxStatus([key.status, sources.status]);

	if (status === 'changed') {
		await aptUpdate(ctx, { cacheValidTime: 0 });
	}

	return { status, changed: status === 'changed' };
};

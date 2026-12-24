import { OperationError } from '../../shared/index.ts';

import type { AptRepositoryOptions } from './repository.types.ts';

export const keyringPath = (name: string): string => `/etc/apt/keyrings/${name}.asc`;

export const sourcesPath = (name: string): string => `/etc/apt/sources.list.d/${name}.sources`;

export const renderSources = ({ name, source }: Pick<AptRepositoryOptions, 'name' | 'source'>): string => [
	'Types: deb',
	`URIs: ${source.uris}`,
	`Suites: ${source.suites}`,
	`Components: ${source.components}`,
	...(source.architectures ? [`Architectures: ${source.architectures}`] : []),
	`Signed-By: ${keyringPath(name)}`,
	'',
].join('\n');

const RepositoryNamePattern = /^[a-z0-9][a-z0-9._-]*$/;

export const assertRepositoryName = (name: string): void => {
	if (!RepositoryNamePattern.test(name)) {
		throw new OperationError('operations.apt.invalid-repository-name', { name, pattern: String(RepositoryNamePattern) });
	}
};

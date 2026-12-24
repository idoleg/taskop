import type { StepResult } from 'taskop-core';

import type { AptRepositoryOptions } from './repository/repository.types.ts';
import type { AptUpdateOptions } from './update/update.types.ts';
import type { AptUpgradeOptions } from './upgrade/upgrade.types.ts';

export interface AptApi {
	/**
	 * Installs only the packages that are missing (`dpkg-query`), all of them in one `apt-get install`.
	 * @example
	 * await apt(ctx).packages(['curl', 'ufw']);
	 */
	packages: (names: readonly string[]) => Promise<StepResult>;
	/** `apt-get update` unless the last successful one is newer than `cacheValidTime`. */
	update: (options?: AptUpdateOptions) => Promise<StepResult>;
	/** Updates the lists first (with the default `cacheValidTime`); `changed` only when packages were upgraded. */
	upgrade: (options?: AptUpgradeOptions) => Promise<StepResult>;
	/**
	 * A third-party repository: its key in `/etc/apt/keyrings` and a deb822 `.sources` file. The lists are updated right
	 * away when the key or the source changed, so the packages of the repository can be installed next.
	 * @example
	 * const { os, arch } = await facts(ctx);
	 *
	 * await apt(ctx).repository({
	 * 	name: 'docker',
	 * 	keyUrl: `https://download.docker.com/linux/${os.id}/gpg`,
	 * 	source: {
	 * 		uris: `https://download.docker.com/linux/${os.id}`,
	 * 		suites: os.versionCodename,
	 * 		components: 'stable',
	 * 		architectures: arch,
	 * 	},
	 * });
	 * await apt(ctx).packages(['docker-ce']);
	 */
	repository: (options: AptRepositoryOptions) => Promise<StepResult>;
}

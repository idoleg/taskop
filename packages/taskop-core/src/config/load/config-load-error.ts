import { TaskopError } from 'taskop-shell/errors';

import type { CoreThrownErrorDetails } from '../../shared/index.ts';

export type ConfigLoadCode
	= 'core.config.import-by-path' | 'core.config.load-failed' | 'core.config.no-default-export' | 'core.config.not-found';

/** The config file is missing, failed to import or exports something else than a config. */
export class ConfigLoadError<Code extends ConfigLoadCode = ConfigLoadCode> extends TaskopError<Code, CoreThrownErrorDetails[Code]> {
	public constructor(code: Code, details: CoreThrownErrorDetails[Code], options?: ErrorOptions) {
		super(code, details, options);
	}
}

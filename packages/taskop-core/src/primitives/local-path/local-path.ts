import path from 'node:path';

import type { AnyContext } from '../../context/index.ts';
import { definePrimitiveFunction } from '../define-primitive.ts';

// A path on this machine, absolute: a relative one is relative to the directory of taskop.config.ts, like
// `defaults.logDirectory`, wherever it comes from — the config, a host, a task or `--var`.
export const localPath = definePrimitiveFunction((_ctx: AnyContext, services, value: string): string => (
	path.resolve(services.rootDirectory, value)
));

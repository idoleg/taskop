import { createBaseConfig } from '../../eslint.base.ts';

export default createBaseConfig(import.meta.dirname, { files: ['taskop.config.ts', 'src/**/*.ts'] });

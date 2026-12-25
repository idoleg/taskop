import { createBaseConfig } from '../../eslint.base.js';

/** @type { import("eslint").Linter.Config[] } */
export default createBaseConfig(import.meta.dirname, { files: ['taskop.config.ts'] });

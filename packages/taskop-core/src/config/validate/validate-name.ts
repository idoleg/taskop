import type { CoreIssue, NameSubject } from '../../shared/index.ts';

// `:`, `,`, `*`, `!`, `@`, `#` and spaces mean something in CLI selectors and in run ids of the plan.
const NamePattern = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

export const findDuplicates = (names: readonly string[]): string[] => (
	[...new Set(names.filter((name, index) => names.indexOf(name) !== index))]
);

// `moduleName` — of a task in a module
export const validateName = (name: string, subject: NameSubject, moduleName?: string): CoreIssue[] => (
	NamePattern.test(name)
		? []
		: [{ code: 'core.config.invalid-name', params: { subject, name, moduleName } }]
);

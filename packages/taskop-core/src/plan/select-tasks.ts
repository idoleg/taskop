import type { ValidatedTask } from '../config/index.ts';

const escapeRegExp = (text: string): string => text.replace(/[.+?^${}()|[\]\\]/g, '\\$&');

// `*` matches any part of one name: module and task names never contain `:` or `*`.
const toPattern = (glob: string): RegExp => new RegExp(`^${glob.split('*').map(escapeRegExp).join('[^:]*')}$`);

// `base` — the whole module, `base:sshd` — one task; both parts may use `*`.
export const matchesSelector = (selector: string, task: ValidatedTask): boolean => {
	const [modulePattern, taskPattern] = selector.split(':');
	const taskName = task.id.slice(task.moduleName.length + 1);

	return toPattern(modulePattern).test(task.moduleName) && (taskPattern === undefined || toPattern(taskPattern).test(taskName));
};

// `docker:restart!` — the selector also confirms its dangerous tasks, like `--yes` for them only
export const ConfirmSuffix = '!';

export interface SelectorMatch {
	readonly selector: string;
	readonly confirms: boolean;
	readonly taskIds: readonly string[];
}

export interface SelectedTasks {
	readonly taskIds: ReadonlySet<string>;
	readonly matches: readonly SelectorMatch[];
	readonly unmatchedSelectors: readonly string[];
	// not `module`, `module:task` or `:task`: `a:b:c`, `base:`, `:` — an error, not a silently shorter selector
	readonly invalidSelectors: readonly string[];
}

// `:reboot` — a root task: its module has no name, and an empty pattern matches only that
const SelectorPattern = /^(?:[^:!]+|[^:!]*:[^:!]+)!?$/;

export const selectTasks = (tasks: readonly ValidatedTask[], selectors: readonly string[]): SelectedTasks => {
	const valid = selectors.filter((selector) => SelectorPattern.test(selector));
	const matches = valid.map((selector): SelectorMatch => {
		const confirms = selector.endsWith(ConfirmSuffix);
		const pattern = confirms ? selector.slice(0, -ConfirmSuffix.length) : selector;

		return { selector, confirms, taskIds: tasks.filter((task) => matchesSelector(pattern, task)).map((task) => task.id) };
	});

	return {
		taskIds: new Set(matches.flatMap((match) => match.taskIds)),
		matches,
		unmatchedSelectors: matches.filter((match) => match.taskIds.length === 0).map((match) => match.selector),
		invalidSelectors: selectors.filter((selector) => !SelectorPattern.test(selector)),
	};
};

// `--tags` keeps tasks with any of the tags, `--skip-tags` removes tasks with any of them.
export const filterByTags = (
	tasks: readonly ValidatedTask[],
	tags: readonly string[] = [],
	skipTags: readonly string[] = [],
): ValidatedTask[] =>
	tasks.filter((task) => {
		const taskTags = task.task.tags ?? [];

		return (tags.length === 0 || tags.some((tag) => taskTags.includes(tag)))
			&& !skipTags.some((tag) => taskTags.includes(tag));
	});

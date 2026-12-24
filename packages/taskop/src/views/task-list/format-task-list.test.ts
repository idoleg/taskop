import { stripVTControlCharacters } from 'node:util';

import { defineConfig, defineHost, defineModule, defineTask } from 'taskop-core';
import { createTaskop } from 'taskop-core/client';
import { describe, expect, it } from 'vitest';

import { createConsoleTheme } from '../../format/index.ts';

import { formatTaskList } from './format-task-list.ts';
import type { TaskListData } from './task-list.types.ts';

const noop = async (): Promise<void> => {};
const web1 = defineHost({ name: 'web1', connection: { host: '10.0.0.1' } });
const theme = createConsoleTheme({ colors: false, slowThresholdMs: 10_000 });

const config = defineConfig({
	hosts: [web1],
	modules: [defineModule({
		name: 'base',
		hosts: web1,
		tasks: [defineTask({
			name: 'docker-daemon',
			description: '/etc/docker/daemon.json: log limits and live-restore',
			tags: ['docker'],
			dangerous: 'Changing daemon.json restarts docker with its containers',
			run: noop,
		})],
	})],
	tasks: [defineTask({ name: 'reboot', description: 'Reboot', run: noop })],
});
const taskop = await createTaskop({ source: { loader: 'memory', config } });
const list: TaskListData = {
	hosts: await taskop.hosts(),
	groups: await taskop.groups(),
	modules: await taskop.modules(),
	tasks: await taskop.tasks(),
	flows: await taskop.flows(),
};

const tasksOf = (lines: readonly string[]): string[] => lines.slice(lines.indexOf('Tasks:') + 1);

describe('formatTaskList', () => {
	it('root tasks come first; without a terminal nothing is wrapped', () => {
		expect(tasksOf(formatTaskList(list, {}, { theme }))).toEqual([
			'  :reboot ........... Reboot',
			'                      hosts: given at run time',
			'  base:docker-daemon  /etc/docker/daemon.json: log limits and live-restore',
			'                      hosts: web1  #docker',
			'                      ! Changing daemon.json restarts docker with its containers',
		]);
	});

	it('--tree shows root tasks first, under a title of their own', () => {
		expect(formatTaskList(list, { tree: true }, { theme }).slice(3, 7)).toEqual([
			'',
			'<root tasks>',
			'  reboot ....... Reboot',
			'                 hosts: given at run time',
		]);
	});

	it('wraps every detail in its column to the width of the terminal', () => {
		const lines = formatTaskList(list, { tree: true }, { theme, columns: 60 });

		expect(lines.slice(-5)).toEqual([
			'  docker-daemon  /etc/docker/daemon.json: log limits and',
			'                 live-restore',
			'                 hosts: web1  #docker',
			'                 ! Changing daemon.json restarts docker with',
			'                 its containers',
		]);
		expect(lines.every((line) => line.length <= 60)).toBe(true);
	});

	it('a terminal too narrow for a column puts the details under the name', () => {
		const lines = formatTaskList(list, {}, { theme, columns: 50 });

		expect(tasksOf(lines).slice(0, 5)).toEqual([
			'  :reboot',
			'      Reboot',
			'      hosts: given at run time',
			'  base:docker-daemon',
			'      /etc/docker/daemon.json: log limits and',
		]);
		expect(lines.every((line) => line.length <= 50)).toBe(true);
	});

	it.each([[false, undefined], [true, undefined], [false, 60], [true, 50]])(
		'in colors (tree: %s, columns: %s) the same text and the same wrapping as without them',
		(tree, columns) => {
			const colored = formatTaskList(
				list,
				{ tree, connections: ['web1'] },
				{ theme: createConsoleTheme({ colors: true, slowThresholdMs: 10_000 }), columns },
			);

			expect(colored.join('\n')).not.toBe(stripVTControlCharacters(colored.join('\n')));
			expect(colored.map((line) => stripVTControlCharacters(line)))
				.toEqual(formatTaskList(list, { tree, connections: ['web1'] }, { theme, columns }));
		},
	);

	it('open connections come first', () => {
		expect(formatTaskList(list, { connections: ['web1'] }, { theme }).slice(0, 3)).toEqual([
			'Open connections: web1 (to close — taskop disconnect)',
			'',
			'Hosts:',
		]);
	});
});

import type { HostChoiceSelector, HostSelector } from './define.types.ts';

/**
 * `hosts` of a task or a module: the hosts are chosen at run time, out of these — a question in a terminal, `--hosts`
 * otherwise. `--hosts` and flows outside them leave the task out of the plan, as with plain `hosts`.
 */
export const chooseFrom = (hosts: HostSelector): HostChoiceSelector => ({ kind: 'choice', hosts });

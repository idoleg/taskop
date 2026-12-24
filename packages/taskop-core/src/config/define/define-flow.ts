import type { Flow } from './define.types.ts';

export type FlowDefinition = Omit<Flow, 'kind'>;

export const defineFlow = (definition: FlowDefinition): Flow => ({ ...definition, kind: 'flow' });

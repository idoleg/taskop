import type { Resolvable } from '../../config/index.ts';
import type { RunContext } from '../../context/index.ts';

export const resolveValue = async <Value>(value: Resolvable<Value>, ctx: RunContext): Promise<Value> => (
	typeof value === 'function' ? (value as (ctx: RunContext) => Promise<Value> | Value)(ctx) : value
);

import { invoke } from 'taskop-core';
import type { ChangeContext } from 'taskop-core';
import { ufwStatus } from 'taskop-shell';

export const ufwIsActive = async (ctx: ChangeContext): Promise<boolean> => invoke(ctx, ufwStatus, undefined, { quiet: true });

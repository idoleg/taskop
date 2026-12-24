import { connection, invoke } from 'taskop-core';
import type { ChangeContext } from 'taskop-core';
import { ufwDefaults, ufwShowAdded } from 'taskop-shell';
import type { AddedRules, UfwDefaultPolicies } from 'taskop-shell';

const Quietly = { quiet: true };

export const readAddedRules = async (ctx: ChangeContext): Promise<AddedRules> => invoke(ctx, ufwShowAdded, undefined, Quietly);

export const readDefaults = async (ctx: ChangeContext): Promise<UfwDefaultPolicies> => invoke(ctx, ufwDefaults, undefined, Quietly);

export const currentConnectionPort = (ctx: ChangeContext): number =>
	connection(ctx).current() === 'bootstrap'
		? ctx.host.bootstrapConnection?.port ?? ctx.host.connection.port
		: ctx.host.connection.port;

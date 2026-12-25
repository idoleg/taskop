import type { TaskopText } from 'taskop-shell/errors';

/** Turns a `TaskopText` into English: a string as it is, a coded text by its catalog. */
export type RenderText = (text: TaskopText) => string;

/** A text for every code of a map: as the type of a catalog it makes a missing or an unknown code a type error. */
export type MessageCatalog<ParamsByCode> = {
	readonly [Code in keyof ParamsByCode]: (params: ParamsByCode[Code], render: RenderText) => string;
};

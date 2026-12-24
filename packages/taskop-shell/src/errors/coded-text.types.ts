/** A value a text is built from: what `taskop` puts into the text of a code. A nested text is rendered too. */
export type TextParam = boolean | CodedText | null | number | readonly TaskopText[] | string | undefined;

export type TextParams = Readonly<Record<string, TextParam>>;

/**
 * A text of a library as data: the code says which text, `params` — what goes into it. `taskop` renders it
 * from its catalog; a client without one (a log file, MCP) keeps the object. `params` are always there, `{}` for none.
 */
export interface CodedText<Code extends string = string> {
	readonly code: Code;
	readonly params: TextParams;
}

/** What `log`, `ask` and the events accept: a string of user code as is, or a coded text of a library. */
export type TaskopText = CodedText | string;

/** The coded texts of a map `{ [code]: params }`: a union where every code goes with its own params. */
export type CodedTextFrom<Params extends Readonly<Record<string, TextParams>>> = {
	readonly [Code in keyof Params & string]: { readonly code: Code; readonly params: Params[Code] };
}[keyof Params & string];

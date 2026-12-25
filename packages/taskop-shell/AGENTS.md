# taskop-shell

Package docs: [README.md](./README.md). Its first part, [How it's built and how to extend it](./README.md#how-its-built-and-how-to-extend-it), holds the layout, the `defineCommand` contract, the rules for the code, tests and fixtures, the generated reference, and adding a command step by step: read it before changing `src/`. The second part, [What's included](./README.md#whats-included), describes `rawShell`/`raw`, the parsers, the error contract, the test helpers and the catalog groups. Fixtures: [fixtures/README.md](./fixtures/README.md).

**Keep README.md up to date.** When a change affects what it says — `rawShell`, `raw`, a parsing helper, the error contract, the exports, a catalog group, the rules for the code — update README.md in the same commit or pull request. Its examples show real results: check a changed example against the code.

**Keep REFERENCE.md generated.** [REFERENCE.md](./REFERENCE.md) is built from the code by `src/reference/reference.test.ts`: never edit it by hand. When adding or changing a command, update its JSDoc, then run `pnpm vitest run src/reference -u` and check the diff. [JSDoc and the reference](./README.md#jsdoc-and-the-reference) describes what the generator reads and what makes the test fail. `src/reference/{typescript,markdown}.test-utils.ts` have a copy in `taskop-operations`: change both, a test checks they are the same.

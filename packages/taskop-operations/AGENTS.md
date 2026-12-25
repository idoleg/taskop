# taskop-operations

Package docs: [README.md](./README.md). Its first part, [How it's built and how to extend it](./README.md#how-its-built-and-how-to-extend-it), holds the `defineOperation` contract, the layout, the rules for the code (boundaries, programs on the host, errors and user-facing text, tests), the generated reference, and adding an operation step by step: read it before changing `src/`. The second part, [What's included](./README.md#whats-included), lists the operations with links to REFERENCE.md.

**Keep README.md up to date.** When a change affects what it says — an operation added or removed, what one is for, the layout, the rules for the code — update README.md in the same commit or pull request. Its examples show real signatures: check a changed example against the code.

**Keep REFERENCE.md generated.** [REFERENCE.md](./REFERENCE.md) is built from the code by `src/reference/reference.test.ts`: never edit it by hand. When adding or changing an operation, update the JSDoc of its export and of every method of its `*Api` interface, then run `pnpm vitest run src/reference -u` and check the diff. [JSDoc and the reference](./README.md#jsdoc-and-the-reference) describes what the generator reads and what makes the test fail. `src/reference/{typescript,markdown}.test-utils.ts` have a copy in `taskop-shell`: change both, a test there checks they are the same.

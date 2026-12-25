# taskop

Package docs: [README.md](./README.md). [Using it](./README.md#using-it) is the short user guide; [Extending the code](./README.md#extending-the-code) holds the layout and the layer order of `src/`, the message catalogs, commands, views and the rules for reporter code. Read it before changing `src/`. For the CLI's place in the architecture, see [docs/cli.md](../../docs/cli.md).

**Keep README.md up to date.** When a change affects what it says — a command, a main flag, a message catalog, a reporter, its options or behavior, `defineReporter`, the folder layout, the rules for the code — update README.md in the same commit or pull request.

**The package entries are API.** `taskop/reporters` and `taskop/messages` (`src/reporters.ts`, `src/messages.ts`) re-export by name what other tools may use; a change to what they export is a user-visible change (a changeset), updates [Package entries](./README.md#package-entries) and `src/package-entries.node.test.ts`. Code the CLI alone needs stays out of them.

# taskop-core

Package docs: [README.md](./README.md) — `define*` versus the core primitives, the facade, errors, the entries, and the rules for the code in [Inside the package](./README.md#inside-the-package). Its architecture — layers and their import rules, contexts and primitives, the runner, transports, events, secrets, testing — is described in [docs/](../../docs/README.md). Read [overview.md](../../docs/overview.md#core-layers) before adding files to `src/`; a change of a layer rule updates it in the same change.

**Keep README.md up to date.** When a change affects what it says — a `define*` function, a primitive, an entry, an exported error class, the rules of the code — update README.md in the same change. Its examples follow the real signatures: check a changed example against the code.

---
name: pipelined
description: Choose and compose pipelined Core APIs for typed failures, absence, collections, state, and resource ownership in TypeScript.
---

Start from the outcome the caller must handle. Use `Maybe` for expected absence, `Result` for a
failure the caller can handle, and `Validation` when independent checks should report their errors
together. Read [Choosing a Container](https://pplnd.dev/basics/choosing/).

When the pipelined MCP is available, call `search` for a symbol and `get_api` for its signatures.
Use the consumer's installed release for version-specific claims. Call `get_examples` when a
signature leaves the composition unclear. If the installed version differs from the server snapshot,
read the installed declarations or run the local compiler.

Pass callbacks and settings first and the piped value last. Keep extraction at the boundary where
the caller chooses what to do with each outcome. Check the finished code against the consumer's
compiler settings.

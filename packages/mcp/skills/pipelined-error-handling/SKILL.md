---
name: pipelined-error-handling
description: Model expected failures, optional input, and independent validation checks with pipelined in TypeScript.
---

Use `Result.tryCatch` at a synchronous throwing boundary and `Task.Result.tryCatch` for a lazy
asynchronous one. Convert the unknown cause to an application error the caller can act on. Use
`Validation.struct` when the caller needs every independent field error in one response.

Use `map` for a successful transformation and `chain` when the next step can itself fail. Use
`match` where both outcomes become a response, a message, or a UI state. Keep optional absence
separate until the caller decides whether it is a failure.

For an example where boundary validation feeds a typed request, read the
[request lifecycle recipe](https://pplnd.dev/recipes/request-lifecycle/).

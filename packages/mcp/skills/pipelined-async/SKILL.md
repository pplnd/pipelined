---
name: pipelined-async
description: Model pipelined asynchronous work that needs typed failures, cancellation, overlap policies, dependency scheduling, caching, or cleanup.
---

Decide who owns the execution before choosing a primitive. An individual lazy computation that can
fail belongs in `Task.Result`. Give overlapping calls to an `Op` manager and choose the strategy
based on what should happen to the active call and to waiting callers. Forward the signal from
`Task.Result.tryCatch` to the underlying operation when it can cancel.

A quiet period and cancellation of running work are separate choices. With autocomplete, establish
when the running request should stop before selecting `restartable` or `debounced`. Check superseded
caller settlement and cancellation with controlled requests.
[Op guide](https://pplnd.dev/guides/op/)

Use `Resource.use` when acquisition, fallible use, and cleanup share a lifetime. Look up Graph for
prerequisite scheduling and Cache for keyed loads shared across callers.

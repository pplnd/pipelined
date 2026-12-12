---
name: pipelined-react
description: Bind pipelined Op managers, Machine actors, loads, resources, and events to React components.
---

Decide where the engine lives and who controls its lifetime. A manager or actor owned by the
application can be observed with `useOp` or `useActor`. The hook subscribes to the existing state,
so keep concurrency policy and transitions on the engine.

Choose `useLoad` for a lifecycle-bound request that needs no existing overlap manager. When an
existing manager should run on a schedule, use `useOpPoll`. A component unmount removes its `useOp`
subscription. Call `abort` deliberately if the component also owns that request.

Update the presentation from the state union. Check the signatures against the installed
`@pplnd/react` and `@pplnd/core` versions.
[React bindings guide](https://pplnd.dev/guides/react-bindings/)

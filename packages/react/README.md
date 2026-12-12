# @pplnd/react

React bindings for [`@pplnd/core`](https://pplnd.dev/): hooks that bind `Task.Result`, `Op`
managers, machine actors, `EventBus` subscriptions, and `Resource` lifecycles to the component
lifecycle.

Hooks bind — they never create state. Everything stateful is plain TypeScript defined outside React:
an `Op.interpret(...)` manager, a `Machine` actor, a `Resource`, an `EventBus`. The hook only
subscribes the component to it and wires the cleanup, so React renders and the engines own
concurrency.

Peer dependencies: `react >= 19` and `@pplnd/core`. Zero runtime dependencies.

> **Install:** `npm install @pplnd/react`. The hooks are documented on
> [pplnd.dev](https://pplnd.dev/guides/react-bindings/).

## Example: a fallible load

`useLoad` runs a lazy `Task.Result` on mount, aborts it on unmount or dependency change, and reports
the lifecycle as `RemoteData` — a state union, not a set of boolean flags:

```tsx check
import { RemoteData, Task } from "@pplnd/core";
import { useLoad } from "@pplnd/react";

// Domain types and presentational components elided from the prose above.
type User = { readonly id: string; readonly name: string; };
type UserError = { readonly kind: "NetworkError"; readonly cause: unknown; };
declare function Spinner(): null;
declare function ErrorNotice(props: { error: UserError; onRetry: () => void; }): null;
declare function Profile(props: { user: User; }): null;

const fetchUser = (id: string) =>
  Task.Result.tryCatch(
    async (signal) => {
      const res = await fetch(`/users/${id}`, { signal });
      if (!res.ok) throw new Error(res.statusText);
      return (await res.json()) as User;
    },
    { onError: (error): UserError => ({ kind: "NetworkError", cause: error }) },
  );

function UserProfile({ userId }: { userId: string }) {
  const { state, reload } = useLoad(fetchUser(userId), { deps: [userId] });

  return RemoteData.matchValue(state, {
    notAsked: () => null,
    loading: () => <Spinner />,
    failure: (error) => <ErrorNotice error={error} onRetry={reload} />,
    success: (user) => <Profile user={user} />,
  });
}
```

Two components mounting the same task issue two requests. There is deliberately no query key, no
cache, no deduplication, and no automatic retry: retries and timeouts belong to the task
(`Task.Result.retry`, `Task.Result.timeout`) or to an `Op` manager bound with `useOp`.

## Hooks

| Hook          | Binds                                             | Returns                              |
| ------------- | ------------------------------------------------- | ------------------------------------ |
| `useLoad`     | A `Task.Result` run on mount and on `deps` change | `{ state: RemoteData, reload }`      |
| `useOp`       | An `Op` manager's observable state                | `{ state, run, abort, reset }`       |
| `useOpPoll`   | `manager.poll` over a `Duration` interval         | `void` — pair with `useOp` to render |
| `useMachine`  | A per-mount `Machine` actor                       | `{ state, send }`                    |
| `useActor`    | A subscription to an externally owned actor       | selected state + typed `send`        |
| `useEventBus` | One `EventBus` event key and its handler          | `void`                               |
| `useResource` | A `Resource` acquisition, released on unmount     | `{ state: RemoteData }`              |

`useMachine` is the one hook that owns state, and it does so on purpose: a modal, a dropdown, or a
single form is per-instance state that must be created and torn down with the component. All
cross-machine wiring stays outside React.

## Guarantees

- **StrictMode-safe.** Actors are created in the mount effect, not during render, so React's mount →
  unmount → remount produces entry → exit → entry with every actor aborted exactly once. `useLoad`
  aborts the first run and lets the second win.
- **SSR-safe.** `Task` is a lazy thunk, so a server render produces `NotAsked` and starts no request
  outside an effect.
- **React Compiler-clean.** The hooks pass both the Babel and the Rust/SWC React Compiler with
  `panicThreshold: "all_errors"`; compiler support is verified in CI.

## Documentation

Guides for every hook, plus the binding model, start at
[React bindings](https://pplnd.dev/guides/react-bindings/).

## Contributing

Contributions of every size are welcome. Start with the
[contributor handbook](https://github.com/pplnd/pipelined/blob/main/CONTRIBUTING.md) or the
[contributor docs](https://pplnd.dev/contributing/).

Participation follows the
[Code of Conduct](https://github.com/pplnd/pipelined/blob/main/CODE_OF_CONDUCT.md). Report security
issues through [SECURITY.md](https://github.com/pplnd/pipelined/blob/main/SECURITY.md), not public
issues.

## License

BSD-3-Clause. See [LICENCE](https://github.com/pplnd/pipelined/blob/main/LICENCE).

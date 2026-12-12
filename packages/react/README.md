# @pplnd/react

React hooks for [`@pplnd/core`](https://www.npmjs.com/package/@pplnd/core). A component can start a
load when it mounts, subscribe to an operation or actor that already exists, or acquire a resource
that needs cleanup on unmount.

## Install

```sh
npm add @pplnd/core @pplnd/react
```

Requires React 19 or later. React and `@pplnd/core` are peer dependencies.

## Load data when a prop changes

When someone picks another release, the notes for the previous selection can still be in flight.
`useLoad` starts a task on mount and whenever the supplied dependencies change. It aborts the old
run's signal, and a result from an older run cannot replace the newer one.

```tsx check
import { RemoteData, Task } from "@pplnd/core";
import { useLoad } from "@pplnd/react";

const loadNotes = (version: string) =>
  Task.Result.tryCatch(
    async (signal) => {
      const response = await fetch(`/releases/${encodeURIComponent(version)}/notes.txt`, { signal });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return response.text();
    },
    { onError: (cause) => ({ message: "Could not load the release notes.", cause }) },
  );

export function ReleaseNotes({ version }: { version: string }) {
  const { state, reload } = useLoad(loadNotes(version), {
    deps: [version],
    keepPrevious: false,
  });

  return RemoteData.matchValue(state, {
    notAsked: () => null,
    loading: () => <p>Loading release notes…</p>,
    failure: (error) => (
      <div>
        <p role="alert">{error.message}</p>
        <button type="button" onClick={reload}>Try again</button>
      </div>
    ),
    success: (notes) => <pre>{notes}</pre>,
  });
}
```

This example uses `keepPrevious: false` so each load shows a loading state. By default, `useLoad`
keeps the previous success or failure visible while the next run is pending. Each mounted hook runs
its own task. The task starts in an effect, so the server render sees `NotAsked`.

## Hooks

| Hook          | When to use it                                                                                               |
| ------------- | ------------------------------------------------------------------------------------------------------------ |
| `useLoad`     | Load data on mount or when dependencies change. Read `state` as `RemoteData` and call `reload` to run again. |
| `useOp`       | Observe an existing `Op` manager and call its `run`, `abort`, or `reset` methods from the UI.                |
| `useOpPoll`   | Poll an `Op` manager while the component is mounted. Pair it with `useOp` to render the state.               |
| `useMachine`  | Start a machine actor for one component and stop it on unmount.                                              |
| `useActor`    | Read state and send events to an actor owned elsewhere. Pass a selector to read part of its state.           |
| `useEventBus` | Subscribe to one event on an existing bus and unsubscribe on cleanup.                                        |
| `useResource` | Acquire a `Resource` on mount and release it on unmount. Read acquisition state as `RemoteData`.             |

See the [React bindings guide](https://pplnd.dev/guides/react-bindings/) for signatures and
examples. The repository tests the hooks with the Babel and SWC React Compiler integrations.

## License

BSD-3-Clause. See [LICENCE](https://github.com/pplnd/pipelined/blob/main/LICENCE).

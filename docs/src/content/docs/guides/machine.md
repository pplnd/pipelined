---
title: Machine — States and Transitions
description: Define explicit states, route events by state, and run lifecycle effects around each state.
---

An upload screen lets the operator cancel while the request is in flight. The response arrives
afterwards and the handler stores it, so the cancelled file reappears as uploaded. The same gap
shows up wherever a screen's behaviour depends on which mode it is currently in, and the conditional
checks scatter across the component.

## Core Behavior

`Machine<States, Events>` is a transition table that maps each state kind to the events it handles
and the next state each handler returns.

- A handler returns the next state; an event without a handler leaves the current state unchanged.
  `Machine.transition` returns the next state directly. A throwing handler propagates to the caller
  and leaves the state unchanged.
- `Machine.interpret` creates an actor that runs entry effects when a state is entered and aborts
  the previous entry's signal when the state changes. A throwing initial entry stops the actor,
  clears its queue, runs its exit path, and disposes its bus subscription before rethrowing.
- A state change also runs the previous entry's cleanup, then its exit hook, notifies subscribers,
  and enters the new state. Callbacks must not throw: a throwing callback stops the remaining
  callbacks for that event, leaves the actor consistent, and propagates to the caller.
- `send` returns the resulting state, queues re-entrant events and processes them in order; `abort`
  stops the actor and runs the active cleanup, completing teardown before propagating a throwing
  cleanup or exit hook.

Reach for `Machine` when handling an event depends on the state the actor is in. A plain
[`EventBus`](/guides/event-bus/) broadcasts messages without state, so every subscriber sees every
matching event. The [type model](/basics/types/) covers definitions and instances, and the
[choosing guide](/basics/choosing/) places the execution shapes side by side.

## Example: File Upload

An upload screen can be idle, uploading, complete, or failed. If the user cancels an upload, a late
response from that upload should not replace the current state.

When an actor receives an event, it checks the current state's handler. A handler returning the same
state object leaves the lifecycle alone; a different state object triggers exit and entry.

### Managing an Upload

The upload state starts a request on entry. The actor passes its signal to the upload, and the
result sends either `COMPLETE` or `FAIL`. `CANCEL` returns to idle while the request is pending.

```ts
import { Machine } from "@pplnd/core";

declare const uploadFile: (
  fileName: string,
  contents: string,
  signal: AbortSignal,
) => Promise<string>;

type UploadState =
  | Machine.State<"idle", void, "uploading">
  | Machine.State<"uploading", { fileName: string; contents: string }, "idle" | "complete" | "failed">
  | Machine.State<"complete", { location: string }, "idle">
  | Machine.State<"failed", { message: string }, "idle" | "uploading">;

type UploadEvents = {
  START: { fileName: string; contents: string };
  COMPLETE: { location: string };
  FAIL: { message: string };
  CANCEL: void;
};

const uploadMachine = Machine.make<UploadState, UploadEvents>({
  idle: {
    on: { START: (_state, file) => Machine.state("uploading", file) },
  },
  uploading: {
    entry: (state, { send, signal }) => {
      void uploadFile(state.value.fileName, state.value.contents, signal)
        .then((location) => send({ kind: "COMPLETE", value: { location } }))
        .catch((error: unknown) => {
          if (!signal.aborted) send({ kind: "FAIL", value: { message: String(error) } });
        });
    },
    on: {
      COMPLETE: (_state, result) => Machine.state("complete", result),
      FAIL: (_state, error) => Machine.state("failed", error),
      CANCEL: () => Machine.state("idle"),
    },
  },
  complete: { on: { CANCEL: () => Machine.state("idle") } },
  failed: {
    on: {
      START: (_state, file) => Machine.state("uploading", file),
      CANCEL: () => Machine.state("idle"),
    },
  },
});

const describe = (state: UploadState) =>
  Machine.match(state, {
    idle: () => "Select a file",
    uploading: ({ value }) => `Uploading ${value.fileName}`,
    complete: ({ value }) => `Uploaded to ${value.location}`,
    failed: ({ value }) => `Upload failed: ${value.message}`,
  });

const actor = Machine.interpret(uploadMachine, {
  initial: Machine.state("idle"),
});
const unsubscribe = actor.subscribe((state) => console.log(describe(state)));

actor.send({ kind: "START", value: { fileName: "report.txt", contents: "Report" } });
actor.send({ kind: "CANCEL" }); // Aborts the request and returns to idle.
unsubscribe();
actor.abort();
```

The actor's guarded `send` prevents an old entry from updating the new state even if the underlying
work ignores its signal. Events accepted by an entry stay queued and are processed in order; the
state at each event's turn decides the transition. To use a machine as a reducer without entry or
exit effects, call `Machine.transition` or `Machine.to.reducer` instead. `send` returns the
resulting state; callbacks must not throw, and an exception propagates to the caller while the actor
stays consistent.

### Feeding the Actor from a Bus

When the commands arrive from elsewhere in the application, subscribe the actor to those kinds. The
subscription forwards only `START` and `CANCEL`; completion is reported by the entry effect that
started the request, through its own `send`.

```ts
import { EventBus } from "@pplnd/core";

const uploadCommands = EventBus.make<UploadEvents>();
const uploadActor = Machine.interpret(uploadMachine, {
  initial: Machine.state("idle"),
});

const stop = EventBus.subscribe(uploadCommands, ["START", "CANCEL"]).tap((message) => {
  uploadActor.send(message);
});
stop();
```

`Machine.interpret` also accepts the bus directly as `bus`, which forwards every kind and lets
unhandled events leave the state unchanged. See [`EventBus`](/guides/event-bus/) for forwarding and
sequence matching.

## Core Operations

### Defining and Inspecting

| Signature                     | What it does                                                  | Return type or behavior              |
| :---------------------------- | :------------------------------------------------------------ | :----------------------------------- |
| `Machine.state(kind, value?)` | Creates a state, optionally with a payload.                   | A state with a `kind` discriminator. |
| `Machine.make(states)`        | Defines a state transition table.                             | `Machine<States, Events>`            |
| `Machine.is(kind)`            | Checks a state's kind.                                        | A curried type guard.                |
| `Machine.match(state, cases)` | Handles each state kind and infers the return union.          | The matching handler's result.       |
| `Machine.match(cases)`        | Curried form for `pipe`; infers state and return from `pipe`. | The matching handler's result.       |

### Transitioning and Running

| Signature                             | What it does                                        | Behavior                                                                                |
| :------------------------------------ | :-------------------------------------------------- | :-------------------------------------------------------------------------------------- |
| `Machine.transition(machine, event)`  | Computes the next state from a supplied state.      | Returns the next state; no lifecycle effects.                                           |
| `Machine.to.reducer(machine)`         | Creates a `(state, event) => state` reducer.        | Returns the next state; a throwing handler propagates.                                  |
| `Machine.interpret(machine, options)` | Starts a stateful actor and runs the initial entry. | Returns the actor; options include `initial`, `id`, `bus`.                              |
| `actor.send(event)` / `getState()`    | Sends an event / reads the current state.           | Returns the resulting state; re-entrant sends queue.                                    |
| `actor.subscribe(fn)`                 | Observes state changes.                             | Returns an unsubscribe function; a throwing listener propagates to the sender.          |
| `actor.abort()` / `isRunning()`       | Stops the actor / checks whether it is running.     | Runs active cleanup and exit; teardown completes before a throwing callback propagates. |

`Machine.State<Kind, Data, AllowedTargets>` restricts which state kinds a transition handler may
return; returning the current state is always allowed. `Machine.is` is curried:
`Machine.is("uploading")(state)`. Both `Machine.match` forms infer payloads and the union of branch
results. The curried form reads its state type from the value it is piped with; called standalone it
needs explicit `<States, R>` type arguments because no state value is present. `Machine.match`
handlers propagate exceptions; an eliminator has no error channel.

`Machine.transition(machine, event)(state)` is data-last. `Machine.to.reducer` is uncurried and fits
`useReducer` directly; a throwing handler propagates and leaves the state unchanged.
`Machine.interpret` runs the initial entry immediately, so an entry effect that fetches starts
before the first `send`. A throwing initial entry rethrows and leaves no actor behind.

### Composing Machines From Blocks

| Signature                                        | What it does                                                      | Behavior                                          |
| :----------------------------------------------- | :---------------------------------------------------------------- | :------------------------------------------------ |
| `Machine.fragment(states, events, priorStates?)` | Types a partial table for one block of a larger machine.          | Handler payloads and returned states are checked. |
| `Machine.merge(machine, fragment)`               | Applies a fragment: per-state `on` handlers merge into the table. | Prior handlers on the same state are preserved.   |

Large machines compose from blocks chained through `pipe`. Each block owns the events it provides
and may attach their handlers onto any state — new or prior — so a base machine never
forward-references states that do not exist yet. A builder constrains the events earlier steps must
have provided: omit a step and the pipe fails to compile at that position, naming the missing event.

A handler on a state the fragment owns must return a state the fragment declares, or one passed as
the third type argument (`priorStates`) when it transitions back to a state an earlier block
provided:

```ts
const withPayment = Machine.block<
	PayingState | FaultState,
	PaymentEvents,
	{ readonly RESET: void },
	Machine.State<"halted">
>({
	selecting: { on: { CARD_INSERTED: () => Machine.state("paying", { session: "t-1" }) } },
	paying: { on: { PAYMENT_APPROVED: () => Machine.state("paying", { session: "approved" }) } },
	fault: { on: { RESET: () => Machine.state("halted") } },
});

const kiosk = pipe(baseMachine, withPayment, withCheckout);
```

## Failure Behavior and Edge Cases

An unhandled event returns the same state, and the actor uses object identity to detect a change:
returning the original object skips lifecycle hooks and subscribers, while a new object triggers
them even when its `kind` is unchanged. Callbacks must not throw: an exception from a transition
handler, listener, entry or exit hook, or cleanup disposer stops the remaining callbacks for that
event, leaves the actor consistent, and propagates to the caller of `transition`, `send`,
`interpret`, `abort`, or the entry-context `send`.

- A throwing transition handler propagates with the state unchanged. The event is consumed, the
  current drain stops, and later queued events stay queued for the next `send`. `Machine.to.reducer`
  propagates the exception as well.
- A throwing cleanup disposer or exit hook finishes the exit bookkeeping (controller aborted,
  `stateEntered` false, references cleared), skips the remaining exit callbacks, advances
  `currentState` to the next state without running listeners or its entry effect, and stops the
  drain.
- A throwing listener stops delivery to the remaining listeners, skips the new state's entry effect,
  and keeps `currentState` at the new state with no controller.
- A throwing entry hook keeps `currentState` at the new state with its controller and no disposer;
  the next transition still runs that state's exit path.
- In every case the actor stays running and consistent, and nothing runs after the first throw. A
  later `send` processes the remaining queue.

`Machine.match` handlers still propagate exceptions; an eliminator has no error channel. Callbacks
must handle expected failures themselves. Use `Result` for synchronous work and `Task.Result` for
asynchronous work. Handle rejected promises inside an async entry effect, as in the upload example:
the actor does not observe a promise returned from an entry, and a rejection is unhandled.
`subscribe` reports subsequent changes only; read `getState()` for the initial state.

`actor.abort()` stops the actor and runs the active cleanup and exit hook. A throwing cleanup
disposer or exit hook still finishes the remaining teardown (`isRunning` false, queue cleared, bus
disposed) before the exception propagates. After abort, later events are ignored and `getState()`
keeps the last state. Aborting is local to the actor; it does not produce the shared
[`Aborted`](/guides/aborted/) outcome used by engines that settle one. `send` called from a
transition, an entry or exit effect, or a subscriber while another event is processing queues the
event and returns the current state immediately; the queued event is processed after the current one
finishes. A guarded `send` from an entry that has already been left or aborted is ignored and
returns `void`.

The optional `bus` must share at least one event kind with the machine, and the shared payloads must
be compatible; that requirement is checked by the compiler. Kinds the machine does not declare are
delivered to `send` and leave the state unchanged. A bus-delivered event has no caller to settle, so
an exception from its callback escapes `EventBus.emit` as documented by
[`EventBus`](/guides/event-bus/). If the initial entry throws, `Machine.interpret` rethrows, the
actor does not start, its queue is cleared, its exit path runs, and its bus subscription is removed.

# pipelined

[![CI](https://img.shields.io/github/actions/workflow/status/pplnd/pipelined/ci.yml?branch=main&style=for-the-badge&color=000&logo=githubactions&label&logoColor=fff)](https://github.com/pplnd/pipelined/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/@pplnd/core?style=for-the-badge&color=000&logo=npm&label&logoColor=fff)](https://www.npmjs.com/package/@pplnd/core)
[![codecov](https://img.shields.io/codecov/c/github/pplnd/pipelined?style=for-the-badge&color=000&logo=codecov&label&logoColor=fff)](https://app.codecov.io/github/pplnd/pipelined)
[![license](https://img.shields.io/badge/-BSD--3--Clause-000?style=for-the-badge)](./LICENCE)

pipelined gives TypeScript functions a way to return the errors their callers can handle. A server
loading its settings can report a file it could not read or JSON it could not parse. Both failures
can appear in the return type.

The same package includes `Maybe` for values that may be absent, `Validation` for collecting
independent errors, and `Task.Result` for async work that can fail. Use `Op` when you also need to
observe a run or decide what happens when runs overlap.

> **Note:** pipelined is pre-1.0. The API may change between minor versions until the 1.0 release.

## Install

```sh
pnpm add @pplnd/core
```

Use TypeScript 6.0 or later with `strict` enabled. `@pplnd/core`, `@pplnd/react`, and `@pplnd/mcp`
support Node.js 24.15 or later and Node.js 26.x (the current and previous LTS lines); odd-numbered
Node releases are not supported. CI runs the suite on the declared floor (Node.js 24.15.0) and on
the pinned toolchain (Node.js 26.15.0). Core has no runtime dependencies. See the
[installation guide](https://pplnd.dev/basics/installation/) for browser, Bun, and Deno support.

## Parse JSON with a typed error

`JSON.parse` throws for malformed input. `Result.tryCatch` turns that exception into a typed error.
The parsed value stays `unknown` until the application checks its shape.

```ts check
import { Result } from "@pplnd/core";

type InvalidJson = { kind: "InvalidJson"; message: string };

const parseConfigJson = (text: string): Result<InvalidJson, unknown> =>
  Result.tryCatch((): unknown => JSON.parse(text), {
    onError: (error) => ({ kind: "InvalidJson", message: String(error) }),
  });

const config = parseConfigJson('{"theme":"dark"}');

if (Result.is.ok(config)) {
  console.log(config.value);
} else {
  console.error(config.error.message);
}
```

## Read a file with a typed async error

`Task.Result.tryCatch` wraps the file read in a task. Calling `readSettings()` starts the read, and
`await` gives you a `Result`. If the caller supplies an `AbortSignal`, the task passes it to
`readFile`.

```ts check
import { readFile } from "node:fs/promises";
import { Task } from "@pplnd/core";

type ConfigReadFailed = { kind: "ConfigReadFailed"; path: string; cause: unknown };

const readConfigText = (path: string): Task.Result<ConfigReadFailed, string> =>
  Task.Result.tryCatch(
    (signal) => readFile(path, { encoding: "utf8", signal }),
    { onError: (cause) => ({ kind: "ConfigReadFailed", path, cause }) },
  );

const readSettings = readConfigText("settings.json");
const loaded = await readSettings();
```

When `Result.is.ok(loaded)` is true, pass `loaded.value` to `parseConfigJson`.

`Result` uses a `kind` field to distinguish success from failure. Its `make.*` functions create
results and its `is.*` guards narrow them. Curried helpers such as `Result.map` take the result last
so they compose inside `pipe`.

## Packages

| Package                                      | Use it for                                                                                                 |
| -------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| [`@pplnd/core`](./packages/core/README.md)   | Typed results, async work, state machines, and data helpers.                                               |
| [`@pplnd/react`](./packages/react/README.md) | Run loads and manage subscriptions and cleanup with React hooks.                                           |
| [`@pplnd/mcp`](./packages/mcp/README.md)     | Give an MCP client release-specific declarations and examples, and check snippets against a local project. |

The package guides and API reference are at [pplnd.dev](https://pplnd.dev/).

## Where to start

- [Quickstart](https://pplnd.dev/basics/quickstart/)
- [Choosing a container](https://pplnd.dev/basics/choosing/)
- [Plain TypeScript first](https://pplnd.dev/basics/plain-ts/)
- [Request lifecycle recipe](https://pplnd.dev/recipes/request-lifecycle/)
- [React bindings](https://pplnd.dev/guides/react-bindings/)

## Development

Install the Node.js and pnpm versions in [`mise.toml`](./mise.toml).

```sh
pnpm install
pnpm check
pnpm check:pr
```

See the [contributor handbook](./CONTRIBUTING.md) for setup and smaller checks. The
[security policy](./SECURITY.md) explains how to report a vulnerability. See the
[Code of Conduct](./CODE_OF_CONDUCT.md) for participation guidelines.

## License

BSD-3-Clause. See [LICENCE](./LICENCE).

# pipelined

[![CI](https://img.shields.io/github/actions/workflow/status/pplnd/pipelined/ci.yml?branch=main&style=for-the-badge&color=000&logo=githubactions&label&logoColor=fff)](https://github.com/pplnd/pipelined/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/@pplnd/core?style=for-the-badge&color=000&logo=npm&label&logoColor=fff)](https://www.npmjs.com/package/@pplnd/core)
[![codecov](https://img.shields.io/codecov/c/github/pplnd/pipelined?style=for-the-badge&color=000&logo=codecov&label&logoColor=fff)](https://app.codecov.io/github/pplnd/pipelined)
[![license](https://img.shields.io/badge/-BSD--3--Clause-000?style=for-the-badge)](./LICENCE)

pipelined gives TypeScript functions a way to return the errors their callers can handle. For
example, a server reading `PORT` can report a missing setting separately from an invalid port. Both
cases appear in the return type.

The same package includes `Maybe` for values that may be absent, `Validation` for collecting
independent errors, and `Task.Result` for async work that can fail. Use `Op` when you also need to
observe a run or decide what happens when runs overlap.

## Install

```sh
pnpm add @pplnd/core
```

Use TypeScript 5.5 or later with `strict` enabled. Core runs on Node.js 18 and later and has no
runtime dependencies. See the [installation guide](https://pplnd.dev/basics/installation/) for
browser, Bun, and Deno support.

## Read a port from configuration

`pipe` passes the result of each step to the next. `Result.chain` runs the port check only when the
setting is present and passes a missing-setting error through to the caller.

```ts check
import { pipe, Result } from "@pplnd/core";

type PortError = { kind: "MissingPort" } | { kind: "InvalidPort"; input: string };

const readPort = (input: string | undefined): Result<PortError, number> =>
  pipe(
    Result.from.nullable((): PortError => ({ kind: "MissingPort" }))(input),
    Result.chain((text): Result<PortError, number> => {
      const port = Number(text);

      return /^[0-9]+$/.test(text) && port >= 1 && port <= 65535
        ? Result.make.ok(port)
        : Result.make.err({ kind: "InvalidPort", input: text });
    }),
  );

const port = readPort("3000");

if (Result.is.ok(port)) {
  console.log(`Listening on port ${port.value}`);
} else if (port.error.kind === "MissingPort") {
  console.error("Set PORT before starting the server.");
} else {
  console.error(`PORT must be an integer from 1 to 65535. Received "${port.error.input}".`);
}
```

The [quickstart](https://pplnd.dev/basics/quickstart/) covers pipelines in more detail. The
[request lifecycle recipe](https://pplnd.dev/recipes/request-lifecycle/) shows how to cancel a stale
request and render the current one.

## Packages

| Package                                      | Use it for                                                                                                 |
| -------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| [`@pplnd/core`](./packages/core/README.md)   | Typed results, async work, state machines, and data helpers.                                               |
| [`@pplnd/react`](./packages/react/README.md) | Run loads and manage subscriptions and cleanup with React hooks.                                           |
| [`@pplnd/mcp`](./packages/mcp/README.md)     | Give an MCP client release-specific declarations and examples, and check snippets against a local project. |

The package guides and API reference are at [pplnd.dev](https://pplnd.dev/).

## Development

Install the Node.js and pnpm versions in [`mise.toml`](./mise.toml).

```sh
pnpm install
pnpm check:pr
```

See the [contributor handbook](./CONTRIBUTING.md) for setup and smaller checks. The
[security policy](./SECURITY.md) explains how to report a vulnerability. See the
[Code of Conduct](./CODE_OF_CONDUCT.md) for participation guidelines.

## License

BSD-3-Clause. See [LICENCE](./LICENCE).

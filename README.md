# pipelined

[![CI](https://img.shields.io/github/actions/workflow/status/pplnd/pipelined/ci.yml?branch=main&style=for-the-badge&color=000&logo=githubactions&label&logoColor=fff)](https://github.com/pplnd/pipelined/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/@pplnd/core?style=for-the-badge&color=000&logo=npm&label&logoColor=fff)](https://www.npmjs.com/package/@pplnd/core)
[![codecov](https://img.shields.io/codecov/c/github/pplnd/pipelined?style=for-the-badge&color=000&logo=codecov&label&logoColor=fff)](https://app.codecov.io/github/pplnd/pipelined)
[![license](https://img.shields.io/badge/-BSD--3--Clause-000?style=for-the-badge)](./LICENCE)

Typed errors, explicit optional values, and composable pipelines for TypeScript — plain objects,
data-last functions, zero dependencies.

The repository is `pipelined`; the npm package is `@pplnd/core`; the guides are at
**[pplnd.dev](https://pplnd.dev/)**.

> **Note:** pipelined is pre-1.0. The API may change between minor versions until the 1.0 release.

## The problem

An API call fails, and the error surfaces as a caught `unknown` three functions away from the call
that caused it. Every return type along the way still claims the call succeeded. Nothing in the
signature says a request can be cancelled, retried, or left pending.

`pipelined` puts those states back into the signature. Failures are values, absence is a value, and
async work is a lazy description that receives an `AbortSignal` instead of a promise that is already
running.

## Install

```sh
pnpm add @pplnd/core
```

Requires TypeScript 5.5+ with `strict` mode. Node 18+, Bun, Deno, and modern browsers are supported.

## A first example

A function that throws leaves error handling to caller memory. `Result<E, A>` makes failure a normal
return value, and the compiler refuses to hand you `.value` until you have checked for `.error`:

```ts check
import { pipe, Result } from "@pplnd/core";

type Config = { apiKey: string; port: number };
type ConfigError = { kind: "InvalidJson"; message: string } | { kind: "MissingApiKey" };

const parseConfig = (raw: string): Result<ConfigError, Config> =>
  pipe(
    Result.tryCatch(
      (): { apiKey?: unknown; port?: unknown } => JSON.parse(raw),
      { onError: (error): ConfigError => ({ kind: "InvalidJson", message: String(error) }) },
    ),
    Result.chain(
      (data): Result<ConfigError, Config> =>
        typeof data.apiKey === "string"
          ? Result.make.ok({
            apiKey: data.apiKey,
            port: typeof data.port === "number" ? data.port : 8080,
          })
          : Result.make.err({ kind: "MissingApiKey" }),
    ),
  );

const config = parseConfig('{"apiKey":"pk_live"}');

if (Result.is.ok(config)) {
  console.log(`Using port ${config.value.port}`);
} else {
  console.log(`Config error: ${config.error.kind}`);
}
```

Every module follows the same conventions: a plain object with a `kind` field, `is.*` type guards,
`make.*` constructors, and curried functions that take their data last so they compose inside
`pipe`.

## What is in the repository

| Package        | Location         | What it is                                                                                                             |
| -------------- | ---------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `@pplnd/core`  | `packages/core`  | Typed errors (`Result`), optional values (`Maybe`), async and stateful engines (`Task`, `Op`, `Machine`), data helpers |
| `@pplnd/react` | `packages/react` | React hooks that bind the core engines to the component lifecycle                                                      |
| `@pplnd/docs`  | `docs`           | The documentation site at [pplnd.dev](https://pplnd.dev/)                                                              |

The complete module index, four worked examples, and the per-module bundle sizes live in the
[`@pplnd/core` README](./packages/core/README.md).

## Where to start

- **[Quickstart](https://pplnd.dev/basics/quickstart/)** — one function, one pipeline, no theory.
- **[Choosing a Container](https://pplnd.dev/basics/choosing/)** — decide between `Result`, `Maybe`,
  `Validation`, and `RemoteData` before you commit to one.
- **[Plain TypeScript first](https://pplnd.dev/basics/plain-ts/)** — you do not need an FP
  background to use this library.
- **[Recipes](https://pplnd.dev/recipes/request-lifecycle/)** — several modules joined in one real
  feature.
- **[React bindings](https://pplnd.dev/guides/react-bindings/)** — hooks that bind, never own,
  state.

## Development

The toolchain is pinned in `mise.toml` (Node 26, pnpm). Setup, the command table, testing rules, and
the module-authoring checklist are in [CONTRIBUTING.md](./CONTRIBUTING.md).

```sh
pnpm install
pnpm check       # lint + format + type tests + typecheck
pnpm check:pr    # the full gate: check + build + coverage + docs
```

## Contributing

Contributions of every size are welcome. Participation follows the
[Code of Conduct](./CODE_OF_CONDUCT.md). Report security issues through
[SECURITY.md](./SECURITY.md), not public issues.

## License

BSD-3-Clause. See [LICENCE](./LICENCE).

# @pplnd/mcp

Use this MCP server to look up pipelined APIs for a specific release, choose a workflow, and check
TypeScript against installed packages. The CLI ships versioned Core and React declarations, guides,
and checked examples.

## Start the server

Build from the workspace root with the project's Node and pnpm versions.

```sh
pnpm --filter @pplnd/mcp... build
```

Set your MCP client's stdio command to `node` and its first argument to the absolute path to
`packages/mcp/dist/cli.js`. Run `node dist/cli.js --help` for the flags. Add
`--workspace /path/to/consumer` for installed-version detection and `check_snippet`. Pointing it at
a monorepo root also resolves `@pplnd/*` packages from that repository's `packages/` directory when
node resolution finds none. The compiled CLI requires Node 22.18 or later, or Node 24.11 or later.
Usage errors exit with code 2; a `--workspace` directory that does not exist exits with code 3.

`dist/cli.js` is one self-contained bundle: all dependencies and the server version are inlined at
build time, and `snapshot.json` sits beside it. Copying `dist/` to any machine with a supported Node
runs the server with no install step.

For the HTTP service, run the following command and point a client to `http://127.0.0.1:3000/mcp`.

```sh
node packages/mcp/dist/cli.js --http 3000
```

HTTP listens on loopback and serves the catalog, recommendations, and source-analysis tools. For
hosting behind an HTTPS reverse proxy on the same machine, set `--http-hostname` to the proxy's
public hostname. The transport checks host and origin headers. `check_snippet` needs the workspace
compiler and is available over stdio only.

## Tools

| Tool            | Input and result                                                                                                                         |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `search`        | Find symbol, guide, and example IDs by `query`. Results are tagged with their package. Set `limit` from 1 to 30.                         |
| `get_api`       | Look up a case-sensitive `symbol` such as `Task.Result.tryCatch` or `useOp`. Read declarations, overloads, and example IDs.              |
| `get_guide`     | Read `id` such as `guides/op`. Add a `section` such as `core-behavior` to retrieve one heading and its subsections.                      |
| `get_examples`  | Read checked TypeScript and its provenance using an `id` from the catalog.                                                               |
| `recommend`     | Supply structured `requirements`. The tool returns symbols, evidence, and choices that change runtime behavior.                          |
| `check_snippet` | Compile `code` using the workspace TypeScript and installed packages. Set `inferExports` for inferred declarations of exported bindings. |
| `analyze_usage` | Inspect `code` for supported patterns such as eager Promise creation and omitted signal forwarding.                                      |
| `migration`     | Inspect `code` for supported native TypeScript patterns and retrieve migration guidance or a replacement.                                |

The five versioned lookup and recommendation tools search both bundled packages unless a `package`
is named; every result and lookup response carries the `package` that served it. When an explicit
`package` misses and the ID exists in the other one, the error names it under `availableIn`. With a
configured workspace, lookup defaults to the installed version. When the installed version differs
from the bundle, responses set `versionMismatch: true` and describe the bundled release. Pass an
explicit `version` to target the bundle; a version absent from the bundle returns
`version_unavailable`.

For autocomplete, call `recommend` with `["cancel-stale-requests", "debounce", "typed-async"]`. Read
the returned Op and Task references and decide whether an active request should stop immediately or
continue during the quiet period.

`check_snippet` uses a strict package-only fixture: the installed Core and React declarations when
available, the workspace's own TypeScript, the strictness flags of its `tsconfig.json` (the response
reports them under `compilerOptions` and `compilerOptionsSource`), and `@types/node` when the
workspace has one. Path aliases and module settings stay package-only. It reports compiler
diagnostics and compiles source without running it. The source tools accept `language: "ts"` or
`"tsx"`. Static usage advice covers named patterns and assigns a location for review, and the
analyzer is scope-aware: a local binding suppresses imported-name advice only inside its own scope.
Semantic mistakes such as duplicate bindings do not stop analysis, but `migration` refuses to
rewrite code the parser could only partially recover, and structural syntax errors report their line
and column.

For a provider that charges every request, choose `quota-per-attempt` to see where to acquire a
permit when retrying. For an ambiguous capacity limit, pass `starts-per-window`, `concurrent-jobs`,
and `exclusive-leases` together. The response asks what the limit counts and links each applicable
guide. React ownership choices include `component-load`, `component-resource`, and
`mounted-polling`.

Usage analysis also advises on explicit JSON shape arguments, a retry sequence wrapped in one
limiter admission, and chaining the second side of a known `These.Both`. These are conditional
suggestions. The analyzer recognizes direct calls and simple same-block constant bindings for the
limiter and the two-sided value.

Combine `typed-events` and `state-transitions` for the events-and-state recipe. Choose
`forward-selected-events` to bridge domains, or `pure-transitions` for reducer dispatch. Combine
`dependency-graph` and `cached-lookups` to compare per-run sharing with reuse across requests.

Usage analysis also recognizes an awaited `EventBus.emit`, an awaited `Graph.run(input)` missing its
graph argument, and reducer dispatch for a local machine definition with entry or exit hooks.

Choosing between sibling modules uses a decision question plus one recommendation per concept. Pass
`fixed-environment`, `threaded-state`, and `paired-outputs` to compare how context travels between
steps. Pass `boolean-check`, `narrowed-type`, and `distinct-identity` to compare what a check should
establish. Pass `boolean-config`, `text-config`, `numeric-config`, `exact-integer-config`, and
`time-quantity-config` to compare configuration parsers. Pass `react-actor-state`,
`owned-actor-state`, and `component-event-subscription` to establish who owns an actor's lifetime.
Pass `request-progress` with any of them when a view must also distinguish request states.

Usage analysis flags a `Deferred.from.Promise` whose promise can reject, an empty `Deferred.race`, a
truthy string literal passed to `Bool.from.truthy`, integer text converted through `number` before
`BigNum.from.number`, and a discarded `EventBus.subscribe(...).tap(...)` inside a `useEffect` body.
It also reports a computation run through both `State.evaluate` and `State.execute` in one straight
line, where `State.run` returns both outputs in one pass.

## Skills and evaluation

The npm tarball includes the four `SKILL.md` files under
[skills](https://github.com/pplnd/pipelined/tree/main/packages/mcp/skills). Install individual skill
folders into your agent's skills directory. The documentation build emits `/llms.txt` and
`/llms-full.txt` from the same documentation collection.

[PipelinedBench](benchmark/README.md) provides six scenarios, five assistance configurations, a
compiler check, and a report for recorded trials.

## Verify and stage

Run `pnpm test:mcp` after building. The tests exercise the CLI in both MCP lifecycles over stdio and
HTTP, and unit-test every module in-process. `pnpm test:coverage` enforces the repository's 100%
per-file coverage gate on the package. `pnpm check:pr` includes these tests.

The independent `Stage MCP package` workflow runs manually from `main`. Configure npm trusted
publishing for that workflow and its `npm-mcp-staging` environment before running it. It verifies
the installed tarball before staging for maintainer promotion, and refuses a version that npm
already serves — bump `packages/mcp/package.json` in the same change as the release it snapshots.

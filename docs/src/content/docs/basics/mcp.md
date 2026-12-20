---
title: "MCP Server — Docs and Checks for Coding Agents"
description: "Serve declarations, guides, checked examples, and snippet checks for @pplnd/core and @pplnd/react over MCP."
---

A developer asks a coding agent to write a `Result` pipeline that parses a form and keeps typed
errors. The agent has no current declarations in context. It writes from stale training data, picks
overloads that do not exist, and produces code that looks plausible and fails to compile.

`@pplnd/mcp` is an MCP server that gives a coding client the declarations, guides, and checked
examples for the bundled releases of `@pplnd/core` and `@pplnd/react`. Against a local project it
can also compile a snippet with that project's installed packages. The server is published on npm as
[`@pplnd/mcp`](https://www.npmjs.com/package/@pplnd/mcp).

## What the server gives an agent

The server exposes a catalog the client queries by symbol, guide, or example instead of loading a
whole reference into context. The catalog contains one release of each package, and lookups search
both by default.

Each lookup reports the catalog version it used. Catalog lookups and `check_snippet` replies also
carry `snapshotBuiltAt`, the ISO-8601 time the bundled snapshot was built, so the age of a
long-lived server's metadata stays visible. With no explicit `version`, a response includes
`versionMismatch: true` when the catalog differs from the installed version. Asking for a version
absent from the bundle returns `version_unavailable`.

## Connecting a client

Use Node.js 24.15 or later in the 24.x series, or Node.js 26.x. The client starts the server with
`npx` when it connects.

| Client             | Command                                                      |
| :----------------- | :----------------------------------------------------------- |
| Claude Code        | `claude mcp add --scope user pipelined -- npx -y @pplnd/mcp` |
| Codex              | `codex mcp add pipelined -- npx -y @pplnd/mcp`               |
| OpenCode 2         | `opencode mcp add pipelined -- npx -y @pplnd/mcp`            |
| GitHub Copilot CLI | `copilot mcp add pipelined -- npx -y @pplnd/mcp`             |
| Gemini CLI         | `gemini mcp add --scope user pipelined npx -- -y @pplnd/mcp` |
| Cline CLI          | `cline mcp add pipelined --yes -- npx -y @pplnd/mcp`         |

Run the OpenCode command from the project that should use it. For OpenCode 1, use the
[local server configuration](https://opencode.ai/v1/docs/mcp-servers/#local).

VS Code and Cursor install the same server from links in the
[package README](https://github.com/pplnd/pipelined/blob/main/packages/mcp/README.md). In ZCode,
open **Settings → MCP Servers → New**, choose **stdio**, and name the server `pipelined`. Set
**Command** to `npx` and **Arguments** to `-y @pplnd/mcp`. For a workspace entry, review and trust
the server in ZCode. The [ZCode MCP guide](https://zcode.z.ai/en/docs/mcp-services) describes the
screen.

If your client uses an `mcpServers` configuration, add this entry.

```json
{
  "mcpServers": {
    "pipelined": {
      "command": "npx",
      "args": [
        "-y",
        "@pplnd/mcp"
      ]
    }
  }
}
```

You can also use `pnpm dlx @pplnd/mcp` or `bunx --package @pplnd/mcp pplnd-mcp` as the launch
command. The server still runs on Node.js.

To run a checkout, install the repository dependencies and build the package from the root:

```sh
pnpm --filter @pplnd/mcp... build
```

Set the client command to `node` and pass the absolute path to `packages/mcp/dist/cli.js` before any
other arguments. Keep `snapshot.json` next to `cli.js` if you copy the build elsewhere.

## Tools

| Tool            | What it returns                                                                          |
| :-------------- | :--------------------------------------------------------------------------------------- |
| `search`        | Matching symbol, guide, and example IDs for a query.                                     |
| `get_api`       | Declarations and overloads for a symbol such as `Task.Result.tryCatch` or `useLoad`.     |
| `get_guide`     | A guide or one of its sections.                                                          |
| `get_examples`  | Checked TypeScript and its source for an example ID.                                     |
| `recommend`     | Guide-backed choices for requirements such as `cancel-stale-requests` and `debounce`.    |
| `check_snippet` | Compiler diagnostics and, with `inferExports`, inferred declarations for exports.        |
| `analyze_usage` | Locations and advice for supported patterns, such as a task that drops its abort signal. |
| `migration`     | Guidance or a replacement for supported native TypeScript patterns.                      |

## Snippet checking with `--workspace`

To check snippets against a local project, append `--workspace /absolute/path/to/project` to the
launch command or add both values to the `args` array. The project needs TypeScript and the
pipelined packages it uses.

```json
{
  "mcpServers": {
    "pipelined": {
      "command": "npx",
      "args": [
        "-y",
        "@pplnd/mcp",
        "--workspace",
        "/absolute/path/to/project"
      ]
    }
  }
}
```

`check_snippet` uses the workspace's TypeScript compiler, installed declarations, and supported
strictness flags from its `tsconfig.json`. It checks an isolated fixture without running the code.
Use `language: "tsx"` for JSX and `package: "@pplnd/react"` to check against the installed React
package version.

## HTTP mode

Start the built server from a checkout:

```sh
node packages/mcp/dist/cli.js --http 3000
```

Connect to `http://127.0.0.1:3000/mcp`. The server listens on loopback. To put it behind a reverse
proxy on the same machine, pass the proxy's public hostname with `--http-hostname`. HTTP serves the
catalog and source analysis. Snippet compilation requires a local stdio connection.

## Where to go next

The [package README](https://github.com/pplnd/pipelined/blob/main/packages/mcp/README.md) covers
launch options and catalog behavior. The npm package includes four
[agent skills](https://github.com/pplnd/pipelined/tree/main/packages/mcp/skills); copy the folders
you use to your client's skills directory. The repository's
[benchmark harness](https://github.com/pplnd/pipelined/tree/main/packages/mcp/benchmark) compares
ways to help a coding client solve the same pipelined tasks, and `pnpm test:mcp` verifies the server
after a build.

For the library itself, start with the [quickstart](/basics/quickstart/), check Node.js and
TypeScript requirements in [installation](/basics/installation/), and look up exact signatures in
the [API reference](/api/). The [repository](https://github.com/pplnd/pipelined) holds the package
source and the rest of the library.

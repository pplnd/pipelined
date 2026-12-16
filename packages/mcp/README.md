# @pplnd/mcp

An MCP server for [pipelined](https://pplnd.dev/). It gives a coding client the declarations,
guides, and checked examples for the bundled releases of `@pplnd/core` and `@pplnd/react`. With a
local project, it can also compile a snippet using that project's installed packages.

## Connect a client

Use Node.js 22.18 or later in the 22.x series, or Node.js 24.11 or later. The client starts the
server with `npx` when it connects.

| Client             | Command                                                      |
| ------------------ | ------------------------------------------------------------ |
| Claude Code        | `claude mcp add --scope user pipelined -- npx -y @pplnd/mcp` |
| Codex              | `codex mcp add pipelined -- npx -y @pplnd/mcp`               |
| OpenCode 2         | `opencode mcp add pipelined -- npx -y @pplnd/mcp`            |
| GitHub Copilot CLI | `copilot mcp add pipelined -- npx -y @pplnd/mcp`             |
| Gemini CLI         | `gemini mcp add --scope user pipelined npx -- -y @pplnd/mcp` |
| Cline CLI          | `cline mcp add pipelined --yes -- npx -y @pplnd/mcp`         |

Run the OpenCode command from the project that should use it. For OpenCode 1, use the
[local server configuration](https://opencode.ai/v1/docs/mcp-servers/#local).

[Install in VS Code](https://insiders.vscode.dev/redirect?url=vscode%3Amcp%2Finstall%3F%257B%2522name%2522%253A%2522pipelined%2522%252C%2522command%2522%253A%2522npx%2522%252C%2522args%2522%253A%255B%2522-y%2522%252C%2522%2540pplnd%252Fmcp%2522%255D%257D)
·
[Install in Cursor](https://cursor.com/en/install-mcp?name=pipelined&config=eyJjb21tYW5kIjoibnB4IC15IEBwcGxuZC9tY3AifQ%3D%3D)

In ZCode, open **Settings → MCP Servers → New**, choose **stdio**, and name the server `pipelined`.
Set **Command** to `npx` and **Arguments** to `-y @pplnd/mcp`. For a workspace entry, review and
trust the server in ZCode. [ZCode setup](https://zcode.z.ai/en/docs/mcp-services)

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

To check snippets against a local project, append `--workspace /absolute/path/to/project` to the
launch command or add both values to the `args` array. The project needs TypeScript and the
pipelined packages it uses.

You can also use `pnpm dlx @pplnd/mcp` or `bunx --package @pplnd/mcp pplnd-mcp` as the launch
command. The server still runs on Node.js.

To run a checkout, install the repository dependencies and build the package from the root:

```sh
pnpm --filter @pplnd/mcp... build
```

Set the client command to `node` and pass the absolute path to `packages/mcp/dist/cli.js` before any
other arguments. Keep `snapshot.json` next to `cli.js` if you copy the build elsewhere.

### HTTP

```sh
node packages/mcp/dist/cli.js --http 3000
```

Connect to `http://127.0.0.1:3000/mcp`. The server listens on loopback. To put it behind a reverse
proxy on the same machine, pass the proxy's public hostname with `--http-hostname`. HTTP serves the
catalog and source analysis. Snippet compilation requires a local stdio connection.

## Tools

| Tool            | What it returns                                                                          |
| --------------- | ---------------------------------------------------------------------------------------- |
| `search`        | Matching symbol, guide, and example IDs for a query.                                     |
| `get_api`       | Declarations and overloads for a symbol such as `Task.Result.tryCatch` or `useLoad`.     |
| `get_guide`     | A guide or one of its sections.                                                          |
| `get_examples`  | Checked TypeScript and its source for an example ID.                                     |
| `recommend`     | Guide-backed choices for requirements such as `cancel-stale-requests` and `debounce`.    |
| `check_snippet` | Compiler diagnostics and, with `inferExports`, inferred declarations for exports.        |
| `analyze_usage` | Locations and advice for supported patterns, such as a task that drops its abort signal. |
| `migration`     | Guidance or a replacement for supported native TypeScript patterns.                      |

The catalog includes one release of each package. Lookups search both by default. Each lookup
reports the catalog version it used, and catalog lookups and `check_snippet` reply with
`snapshotBuiltAt`, the ISO-8601 time the bundled snapshot was built, so the metadata age of a
long-lived server is visible. With no explicit `version`, the response includes
`versionMismatch: true` if that catalog differs from the installed version. If you request a version
absent from the bundle, the tool returns `version_unavailable`.

`check_snippet` uses the workspace's TypeScript compiler, installed declarations, and supported
strictness flags from its `tsconfig.json`. It checks an isolated fixture without running the code.
Use `language: "tsx"` for JSX and `package: "@pplnd/react"` to check against the installed React
package version.

## Skills and development

The npm package includes four
[agent skills](https://github.com/pplnd/pipelined/tree/main/packages/mcp/skills). Copy the folders
you use to your client's skills directory.

Run `pnpm test:mcp` after building to verify the server. The repository's
[benchmark harness](https://github.com/pplnd/pipelined/tree/main/packages/mcp/benchmark) compares
several ways to help a coding client solve the same pipelined tasks.

## License

BSD-3-Clause. See [LICENCE](https://github.com/pplnd/pipelined/blob/main/LICENCE).

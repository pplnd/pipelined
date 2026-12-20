---
title: Local Workflow
description: Set up the repository, run one test, and open a focused pull request.
---

This page covers the day-to-day loop. The [contributor handbook](/contributing/) explains where the
rules live; [Testing](/contributing/testing/) and [Adding a Module](/contributing/modules/) cover
the code expectations.

## Set up

Development uses the Node and pnpm versions pinned in
[mise.toml](https://github.com/pplnd/pipelined/blob/main/mise.toml); `mise install` picks them up.
`@pplnd/core`, `@pplnd/react`, and `@pplnd/mcp` support Node.js 24.15 or later and Node.js 26.x (the
current and previous LTS lines); odd-numbered Node releases are not supported. CI runs the suite on
the declared floor (Node.js 24.15.0) and on the pinned toolchain (Node.js 26.15.0).

```sh
git clone https://github.com/pplnd/pipelined.git
cd pipelined
mise install
pnpm install
```

If you do not use [mise](https://mise.jdx.dev/), install the same Node and pnpm versions yourself —
[mise.toml](https://github.com/pplnd/pipelined/blob/main/mise.toml) is the source of truth. The root
workspace includes the documentation site; `pnpm install` installs both.

## The loop

```sh
pnpm test:coverage        # 100% per-file coverage
pnpm check                # typecheck, type tests, lint, format

pnpm test src/Core/__tests__/Result.test.ts
pnpm test:types src/Core/__tests__/Result.test-d.ts

pnpm format
pnpm check:pr             # full code gate
```

For a docs-only change:

```sh
pnpm docs:dev             # http://localhost:4321
pnpm format
pnpm check:docs           # formatting, size metadata, links, snippets, build
```

`pnpm check` is the fast inner loop. The code CI job runs `pnpm check`, `pnpm build`, and
`pnpm test:coverage`; the docs CI job runs `pnpm check:docs`. Between them, CI covers exactly what
`pnpm check:pr` covers.

## Your first change

1. Find the module and its guide. Read both before editing.
2. Add the smallest failing test that describes the behavior.
3. Make the change.
4. Run the single test, then `pnpm test:coverage`.
5. Run `pnpm check:pr` or `pnpm check:docs`.
6. Format before committing: `pnpm format`. The formatter covers TypeScript, JSON, and Markdown.

If the change touches a hot path, run `pnpm bench` and compare the before and after numbers. Do not
claim a performance win without a benchmark.

## Pull requests

- Keep one concern per pull request. A focused change is easier to review and revert.
- Use a short imperative subject. The repository history uses prefixes such as `feat:`, `fix:`,
  `docs:`, and `test:`.
- Sign off every commit (`git commit -s`). CI rejects commits without a `Signed-off-by` trailer
  matching the commit author; pull requests are rebase-merged, so the trailer stays in `main`. See
  the [Developer Certificate of Origin](https://github.com/pplnd/pipelined/blob/main/DCO).
- Link the issue for a public API change or a new module.
- Do not edit the package version. Maintainers handle releases.

The pull request template lists the checks. CI runs the code verification suite for source changes
and the documentation suite for documentation changes. Source changes also run the documentation
suite, because guide snippets compile against `src` and the API reference is generated from it.

## CI

| Job                        | What it runs                                                                                               |
| :------------------------- | :--------------------------------------------------------------------------------------------------------- |
| DCO Sign-off               | Verifies the `Signed-off-by` trailer on every commit in a pull request.                                    |
| Code Verification          | `pnpm check`, `pnpm build`, and `pnpm test:coverage` on Node.js 26.15.0; runtime suite on Node.js 24.15.0. |
| Documentation Verification | `pnpm check:docs`: formatting, bundle metadata, links, snippets, and the Astro build.                      |

If a check fails, reproduce it with the matching local command before pushing again.

## Troubleshooting

- **Wrong Node or pnpm version.** Run `mise install` and check `node -v` and `pnpm -v`. The pinned
  versions are in `mise.toml`.
- **The Toolchain test fails after a pnpm bump.** `package.json` derives `packageManager` from
  `mise.toml`; run `pnpm toolchain:update`.
- **Formatting fails on Markdown.** Run `pnpm format`. Plain `dprint fmt` only covers the default
  configuration and leaves the Markdown config untouched.
- **The docs server will not start.** Stop the existing Astro server or use the port it reports.
- **Coverage fails.** Open `coverage/index.html` and add a test for the uncovered branch. Do not add
  `/* v8 ignore */`.
- **Type tests fail.** Run the single `.test-d.ts` file; the compiler message names the expression
  that lost its type.

## Versioning and releases

`@pplnd/core` carries the release version: a `vX.Y.Z` tag must match `packages/core/package.json`,
and CI rejects a tag that disagrees with it. `@pplnd/react` starts its published history at the
`0.0.1-stage` pre-release, staged under the `stage` dist-tag, and joins the stable line when a
release adopts the tag version in its manifest. The root manifest is private and versionless, so the
published manifests are the only sources of truth. The `0.0.0-stage` identifier is reserved by npm
as the placeholder version it creates for a brand-new package, so release versions must avoid it.

To cut a release, a maintainer sets the version in the manifests that ship, commits, and pushes a
`vX.Y.Z` tag. The publish workflow validates the tag, packs each workspace package, and stages them
on npm with provenance: stable versions under `latest`, and any prerelease version — a tag with a
prerelease suffix, or the react/mcp `0.0.1-stage` history — under `stage` for every package. A
maintainer then approves the staged packages with 2FA, approving `@pplnd/core` before `@pplnd/react`
so the pre-release peer dependency resolves. Install the pre-release with
`npm install @pplnd/react@stage`. Contributors do not edit version fields. Breaking API changes are
allowed when they remove a concrete defect or materially improve the developer experience, but they
need an issue and a migration note.

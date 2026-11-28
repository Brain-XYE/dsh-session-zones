# Contributing to dsh-session-zones

Thanks for taking the time to contribute. This project is small on purpose:
zero runtime dependencies, one build step, and tests that run with plain
`node`. Please keep it that way unless there is a strong reason not to.

## Prerequisites

- Node.js 22 or newer
- DeepSeek Harness Desktop 0.2.2-rc.5 or newer (0.2.x) if you want to try the
  plugin in the real app

## Local workflow

```bash
git clone https://github.com/Brain-XYE/dsh-session-zones.git
cd dsh-session-zones
npm run verify     # build + syntax check + unit tests + smoke tests
```

`npm run verify` is the same command CI runs. There is nothing to install.

### Trying your change in DSH

1. Build: `npm run build` (regenerates `lib/client.js`).
2. In DSH: *Settings → Plugins → Add plugin*, pick this directory. The plugin
   manager links the checkout instead of copying it.
3. Reload the page with `Ctrl+Shift+R`; the Host half needs a Desktop restart.
4. Switch back to the official sidebar with the footer button at any time.

> Two bundles cannot fill `sidebar.workspaces` at once. Disable any other
> sidebar replacement (for example `dsh-better-workspace`) before testing.

## Project layout

| Path | What lives there |
| --- | --- |
| `src/pure.mjs` | Validation, forest building, ordering. Pure functions, no imports. |
| `src/seats.mjs` | Reads official row-seat occupants from the slot ledger. |
| `src/client-body.mjs` | Plugin entry, dictionaries, styles, dialogs, icons, catalog. |
| `src/browser.mjs` | The inline sidebar component itself. |
| `lib/index.js` | Host half: state file and the `GET`/`POST` route. |
| `lib/client.js` | Build output. **Never edit by hand.** |
| `scripts/build-client.mjs` | Concatenates the four client sources into `lib/client.js`. |
| `test/` | `node:test` suites for the pure model and the Host route. |
| `scripts/*-smoke.mjs` | Module-loader and render smoke checks. |

See [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) for the data flow, the
revision protocol, and the invariants the code relies on.

## What we accept

- Bug fixes with a regression test, or a precise reproduction if the bug needs
  the real DSH window.
- Compatibility work for a new DSH release, with the tested version recorded in
  `package.json` (`engines.dsh`) and in the README compatibility table.
- Focused UX improvements that do not add dependencies or a second source of
  truth for grouping.

## What we avoid

- **Changing session or workspace titles.** Grouping is explicit metadata; the
  title-based approach is deliberately out of scope (see the README comparison
  with `dsh-better-workspace`).
- **Writing to session logs, `cwd`, `workspace.json` or `AGENTS.md`.**
- **Runtime dependencies.** The client half is a hand-written classic script
  that only consumes `react` from the host module table.
- **Global CSS or DOM manipulation outside the plugin's own subtree.**
- **Silently swallowing a failed save.** A failed write must surface as "not
  synced" in the UI.

## Commits and pull requests

- Commit messages: imperative mood, English, optionally Conventional Commits
  (`fix: …`, `feat: …`, `docs: …`).
- One logical change per pull request. Update `CHANGELOG.md` under
  `## [Unreleased]` for user-visible changes.
- Run `npm run verify` before pushing; CI runs it again.
- Fill in the pull request template, including what you verified manually (a
  screenshot or a short recording of the sidebar is welcome).

## Reporting bugs

Open an issue with the template. Include:

- DSH Desktop version (`Settings → About`) and Node version.
- Whether the official sidebar still works (the footer *Native* button).
- Console output from `Ctrl+Shift+I` filtered by `session-zones`.
- The contents of `$DSH_HOME/storages/dsh-session-zones/state.json` **after
  removing session ids** if the bug involves data.

Security issues: see [`SECURITY.md`](SECURITY.md) instead of a public issue.

## License

By contributing you agree that your contribution is licensed under the MIT
License.

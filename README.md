<div align="center">

<img src="icon.svg" width="76" height="76" alt="Session Zones">

# dsh-session-zones

**Nestable session zones for the DeepSeek Harness sidebar.**

Explicit groups that never touch your titles · native rows, menus and seats ·
one click back to the official list

[![ci](https://github.com/Brain-XYE/dsh-session-zones/actions/workflows/ci.yml/badge.svg)](https://github.com/Brain-XYE/dsh-session-zones/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-2477b8.svg)](LICENSE)
[![DSH](https://img.shields.io/badge/DSH-0.3.0--rc.2-2477b8.svg)](#compatibility)
[![Dependencies](https://img.shields.io/badge/runtime%20dependencies-0-2e9e5b.svg)](package.json)

[English](README.md) · [简体中文](README.zh-CN.md)

</div>

![Sidebar structure](assets/sidebar-structure.svg)

> Structure diagram, not a screenshot: the plugin renders a real DSH sidebar, and
> the honest way to show it is for you to install it.

## Why

DeepSeek Harness gives every session a workspace, but only one level of it.
Forty sessions in one workspace become a flat, unsearchable wall. The usual
answers are unsatisfying:

- **More workspaces.** A workspace *is* a directory: your `cwd`, file sandbox and
  `AGENTS.md` chain move with it, and existing sessions cannot be migrated into a
  new one. Good for separate repositories, wrong for "CSAPP, data structures,
  digital circuits" inside one project.
- **Rename sessions into `folder/topic`.** Cheap, but your titles become
  structure, the grouping disappears the moment someone renames a session, and
  you cannot have an empty folder waiting for next week.

This plugin adds a third answer: **zones**. A zone is explicit UI metadata — a
name, a parent, an order, a pinned flag — stored next to a `sessionId → zoneId`
map. Sessions keep their titles. Workspaces keep their directories. Zones can be
empty, nested, pinned, renamed, deleted and exported without touching a single
session log.

## Features

| | |
| --- | --- |
| **Nestable zones** | Any depth up to 32 levels, created from a zone row's `+`, the header `+`, or the workspace menu. Empty zones are first-class. |
| **Pins that cascade** | Pin a top-level zone to lead the top level; pin a nested zone to lead its siblings; pinning a session pins the whole chain of zones that contains it. Pinned rows always sort before unpinned ones. |
| **One global tree, per-workspace Loose** | If several workspaces exist, zones are still one tree. Unassigned sessions keep one temporary area per workspace, labelled with the workspace name; a user-created folder also named `Loose`/临时区 stays an ordinary folder. The workspace title opens a menu for new sessions and workspace management. |
| **Drag to order** | Drag a session to the top/bottom half of another session row to insert it there (also across zones), drag a zone to the top/bottom of another zone to reorder (or into the middle to nest it). Dashed targets and a 2px insert line show the drop position. |
| **Drag to reference or open** | Session rows expose DSH's official `application/x-dsh-session` drag payload: drop a session on a composer to insert a session reference, or on the right sidebar to open it there. The drag image matches the official rounded preview. |
| **Official rows** | The row mounts the occupants of `sidebar.session.row.leading` / `trailing` and `sidebar.workspaces.session.row.action` from the slot ledger, so official pin/archive buttons, schedule badges and third-party decorations such as `dsh-cost-meter` keep working. |
| **Official menus** | Right-click a session or folder (and session `…`) opens the real `ctx.contextMenus`; the workspace manager uses the official workspace menu. Folder targets contribute new nested zone, new session, pin, rename, hide and delete. |
| **Hidden folders** | Right-click a folder → *Hide folder* hides the whole branch (including its sessions) without moving or archiving anything. *Actions* → *Show hidden folders* reveals hidden branches in place; their context menu then offers *Unhide folder*. |
| **Completion and authorization alerts** | *Actions* → *Completion and authorization alerts* (a toggle, off by default). On Windows each notice is a separate black, always-on-top desktop window at the bottom-right, independent of the DSH window: it stays visible after DSH is minimized or closed, grows to fit its actual content, shows a coloured ten-second countdown line at the bottom and then disappears. Only overflow uses a slim dark rounded scrollbar; there is no white system scrollbar and no reserved empty footer. Completions and approval requests both play a synthesized local chime. Approval windows offer *Allow once* and *Reject* through the official pending request. Simultaneous notices stack upward by actual window height; stale or replaced approvals cannot be answered accidentally. A new unread completion also opens its folder path in the sidebar. |
| **Archive on delete** | Deleting a folder removes that folder and its nested folders, then archives its conversations through DSH's native archive. Running conversations ask before stopping; only after every archive succeeds is the folder removed. |
| **Hover card** | After 800 ms: title, working directory, relative time, `sidebar.session.row.hover` occupants (cost breakdowns) and a status line. |
| **Keyword search** | Space-separated keywords (all must match) cover title, Session ID, conversation content and zone names. Title/ID matches are instant; content matches arrive after ~250 ms and show a snippet. |
| **Archive filter and backups** | Work with archived sessions without leaving the tree; the *Actions* menu exports/imports the zone structure with a preview and an automatic `state.prev.json` rollback copy. |
| **Built-in help** | The *Actions* menu opens the usage guide in a centered app-wide dialog with normal reading text instead of squeezing it into the sidebar. |
| **One click back** | The footer button disposes the registration and the official browser returns, unchanged. Disabling the plugin does the same. |
| **Safe state** | Atomic writes, a `revision` optimistic lock (stale writers get `409` and refresh), corrupt-file quarantine, and a read-only cache when the host route is unavailable. |
| **Safe upgrades** | Host state is versioned and migrated automatically (v1 → v2). Timestamped backups and `state.prev.json` are kept without user action, a valid backup is restored after corruption, stale clients are rejected, and the panel stays read-only until the matching Host has loaded. |

## Relationship to `dsh-better-workspace`

This project was directly inspired by
[`KannaKuron/dsh-better-workspace`](https://github.com/KannaKuron/dsh-better-workspace),
which showed that a third-party plugin can fill the sidebar's single
`sidebar.workspaces` slot and still keep the official rows useful. Credit for
that discoverable pattern belongs to its author; we did not copy its source, and
its licence and feature set are its own.

Two seams were worth learning from, and both are used here:

1. **Slot-ledger row seats.** A browser that *replaces* `sidebar.workspaces`
   cannot render the official child slots, because those slots are owned by the
   declaring entry. Reading the occupants out of `ctx.slots.entries(name)` and
   mounting them with their own `inject` face restores official decorations —
   including other plugins' contributions. See [`src/seats.mjs`](src/seats.mjs).
2. **Context-menu contributions instead of a private menu.** `ctx.contextMenus`
   lets a plugin add items next to the official ones, so native actions keep
   their implementation and future official entries appear automatically.

We deliberately did **not** adopt the rest of that design:

| | dsh-session-zones | dsh-better-workspace |
| --- | --- | --- |
| Grouping source | explicit `groups` + `assignments` in one state file | `/` segments inside session and workspace titles |
| Titles | never modified | rewritten to encode the tree |
| Hierarchy | one explicit tree, any depth | disk nesting × title segments, two orthogonal layers |
| Empty zones | first-class, no marker needed | needs a declared-group mechanism |
| Identity | stable zone ids; renaming a zone keeps assignments | group identity is the title string |
| Sync model | Host JSON with a revision lock, export/import | derived from titles, no second store |
| Scope | tree, pins, search, archive filter, import/export | additionally appearance themes, batch selection, 21 languages |

If you want title-derived grouping, themeable colours, batch moves or a very
large feature surface, use `dsh-better-workspace`. If you want a small,
predictable plugin that groups without touching your data, this one is for you.
**Both fill `sidebar.workspaces`, so only one of them can be active.**

## Install

Requirements: DeepSeek Harness Desktop `0.2.2-rc.5` or newer (tested on
`0.3.0-rc.2`), Node 22+ on the machine that runs it.

### From a release archive (recommended)

1. Download `dsh-session-zones-1.2.0.tgz` from
   [Releases](https://github.com/Brain-XYE/dsh-session-zones/releases).
2. Extract it into a folder you keep, for example
   `%USERPROFILE%\dsh-plugins\dsh-session-zones`. The archive unpacks to a
   `package/` directory; that directory (the one containing `package.json`) is
   the plugin folder.
3. In DSH: **Settings → Plugins**, add a local plugin/bundle, and point it at
   that folder.
4. Reload the window with `Ctrl+Shift+R`. The Host half loads on the next
   Desktop restart, so restart once if the tree does not appear.
5. The sidebar switches to zones by itself; the footer button now reads
   *Native* and takes you back at any time.

### From source

```bash
git clone https://github.com/Brain-XYE/dsh-session-zones.git
```

Then add the checkout's folder through **Settings → Plugins** exactly as above.
The plugin manager links the directory, so `npm run build` is enough to update
the running client (reload the window afterwards).

### Upgrading from a pre-1.0 development build

If you previously installed `@local/dsh-session-groups`, remove that bundle
first: two bundles cannot fill `sidebar.workspaces`. Your zones are not lost —
the plugin reads `storages/dsh-session-groups/state.json` automatically, migrates
it and writes the new location. See [CHANGELOG.md](CHANGELOG.md).

## Usage

- **Workspaces** — click the workspace title in the header: start a new session
  in any workspace, add a workspace, or open the workspace manager (add, new
  session, official rename/delete menu).
- **Create** — the header `+` creates a top-level zone; a zone row's `+` offers
  *New nested zone* / *New session in this zone*. Starting a session in a zone
  uses the current session's workspace and asks when several workspaces exist.
- **Assign** — drag a session onto a zone row, or use the row's folder button /
  right-click → *Move to zone…*. Drop on the temporary area of the session's own
  workspace to unassign.
- **Pin** — the pin button on a zone row; pins apply per level and always sort
  before unpinned siblings. Pinning a session pins its whole zone chain.
- **Rename / delete** — hover a zone row or right-click it. Deleting a folder
  removes that folder and every nested folder and archives all sessions inside
  through DSH's archive; sessions are never deleted. With running conversations,
  the dialog asks whether to stop and archive them first.
- **Hide / unhide** — right-click a folder → *Hide folder*. *Actions* →
  *Show hidden folders* shows hidden branches in place; right-click a hidden
  folder there → *Unhide folder*.
- **Completion and authorization alerts** — turn on *Actions* →
  *Completion and authorization alerts*. On Windows, a completion plays a local
  chime and opens a black topmost window at the bottom-right of the desktop,
  sized to its content with a thin coloured countdown bar that shrinks over
  ten seconds. An
  approval request gets the same kind of window with *Allow once*, *Reject* and
  *Details*. PowerShell/WPF renders it in an independent process, so minimizing
  or quitting DSH does not take it away. Every window starts a fresh 10-second
  lifetime and disappears automatically without a reply (the approval is not
  rejected). Simultaneous notices stack upward using their real window heights
  and keep their own action target;
  an answered, withdrawn or replaced request cannot be answered from its old
  window. Turning the switch off closes all current native windows without
  changing unread markers or pending approvals. A new unread completion expands
  its folder path once without moving focus or revealing hidden folders.
  **Restart DSH Desktop once to load the new Host half; environments without the
  native bridge fall back to the in-app notice.**
- **Order** — drag a session to the top/bottom half of another session row to
  insert it there (this also works across zones); drag a zone to the top/bottom
  of a zone row to reorder siblings and move it to that parent, or drop it on
  the middle of another zone to nest it. A dashed target marks "into", a 2px
  line marks the insert position.
- **Reference** — drag a session onto any chat composer to insert a Session
  reference; drop it on the right sidebar to open the session there.
- **Find** — space-separated keywords; every keyword must match title, Session
  ID, content or a zone name. Title/ID matches are instant; content matches
  arrive after ~250 ms and show a snippet under the title.
- **Archive** — *Show archived* in the header adds a flat archived section; the
  session menu still does the archiving.
- **Back up / help** — the *Actions* menu (rightmost header icon) exports and
  imports the same JSON the Host stores, with a preview before importing, and
  opens the built-in usage guide in a centered, app-wide dialog.

Startup layout is deterministic: every workspace's temporary area is open, every
zone and the archived section are collapsed. Expansions last for the current
window only; with alerts on, a newly unread completion briefly opens its own path.

## What it does not do

- It does not rename your sessions or workspaces, and it has no "title syntax".
- It does not move sessions between workspaces or change `cwd`.
- It does not bundle a theme system, emoji icons or batch selection.
- It does not sync zones across machines; the state file is local.

## Data and privacy

Zones live in one file:

```
$DSH_HOME/storages/dsh-session-zones/state.json     # default: ~/.dsh/…
```

It contains zone names, parent links, order, pin order, hidden-folder ids, the
`sessionId → zoneId` map and the optional `sessionOrder` lists — nothing else.
No conversation text, no file paths, no credentials.

- Writes are atomic (`tmp` + `rename`) and serialized; a stale writer gets `409`
  and refreshes instead of overwriting.
- A corrupt file is renamed to `state.corrupt-<timestamp>.json`; the Host restores
  the newest valid timestamped backup (or `state.prev.json`) when one exists, and
  otherwise starts empty instead of blocking DSH.
- Before replacing the state file the Host copies the previous one to
  `state.prev.json` and a timestamped copy under `backups/` (the newest 12 are
  kept). These need no manual action.
- Host state version 1 (1.0–1.1.1) is migrated to version 2 automatically on the
  first read; its groups, assignments, pins and order are preserved.
- The window keeps a `localStorage` cache (`dsh.session-zones.cache.v1` and
  `.view.v1`) so the tree survives a Host route hiccup.
- The attention toggle lives in `localStorage['dsh.session-zones.attention.v1']`
  and is never written to the Host state file. Reminders only read official
  unread / pending-approval state. Native windows contain the session name, the
  official request reason and any available command summary; they communicate
  with the Host through local temporary files and never access the network. The
  browser fallback notification (used only when native windows are unavailable)
  contains the notice title, session name and tool name only.
- Uninstalling leaves the state file behind; delete the directory to reset.

## Compatibility

| Surface | Status |
| --- | --- |
| DSH Desktop `0.3.0-rc.2` | Tested (current baseline) |
| DSH Desktop `0.3.0-rc.5` | Local, unreleased attention experiment loaded here; `sessionStatus`, `PendingApproval.answer()` and the `shell.overlay` contract were re-read from this installation |
| DSH Desktop `0.2.2-rc.5` | Tested (previous baseline) |
| DSH Desktop `0.2.2-rc.5` – `0.3.x` | In range; interim releases are not individually tested |
| DSH `0.4.x` | Out of range — re-check the slot contracts first |
| Session drag to composer / right sidebar | Uses the official `application/x-dsh-session` contract; needs DSH 0.3.0-alpha.1+ for the reference drop target |
| Node | ≥ 22 (the client bundle is plain ES2020-era JavaScript) |
| `dsh-cost-meter` | Composes: row cost badge (`row.action`) and cost detail (hover card) |
| `dsh-all-usage`, `dshmarket` | No shared slots; coexist |
| `dsh-better-workspace` | **Conflict** — both fill `sidebar.workspaces` |

The plugin degrades instead of breaking: if a slot or service disappears, the
affected decoration or feature goes quiet, and the *Native* button always
restores the official sidebar.

## Troubleshooting

| Symptom | Likely cause / fix |
| --- | --- |
| No zones button in the footer | The bundle is not enabled, or the window is running a cached bundle: `Ctrl+Shift+R`, then restart Desktop. |
| Footer button exists, sidebar unchanged | Another bundle fills `sidebar.workspaces` (for example `dsh-better-workspace`). Disable it and reload. |
| Sidebar is empty after install | The Host half has not loaded yet; restart Desktop. |
| "Not synced" dot | The Host route is unreachable or the Host half is older than the client. Restart Desktop to load the matching Host, then refresh the window; the panel is read-only until then. |
| Zone pins disappear after a change | Fixed in 1.0.0; upgrade from any 0.1.x build. |
| Every workspace has its own temporary area | Expected — since 1.2.0 unassigned sessions stay grouped by workspace. A user-created folder with the same name is still a normal folder. |
| Sessions missing from the tree | Subagent sessions are hidden by design; archived sessions need *Show archived*; hidden folders need *Show hidden folders*; sessions of unregistered workspaces appear under the fallback temporary area. |
| Want a clean slate | Delete `$DSH_HOME/storages/dsh-session-zones/` while DSH is closed. |

## Development

No dependencies, no bundler, no install step:

```bash
npm run verify    # build + syntax check + unit tests + smoke tests
```

| Script | What it does |
| --- | --- |
| `npm run build` | Concatenates `src/*` into `lib/client.js` |
| `npm run check` | `node --check` on both output files |
| `npm test` | Pure model (28 cases), Host route (8 cases), attention controller (30 cases) and native bridge (8 cases) suites |
| `npm run smoke` | Module-loader registration + a real render against a hook shim, including session drag, per-workspace Loose areas, the folder context menu, hidden-folder defaults, the approval card with one-shot answer, and the completion card with expiry |

For this local experiment the real PowerShell/WPF popup was separately checked for its bottom-right black appearance, staying visible after the Node parent exited, its 10-second automatic close, and returning `allowed-once` after a real UI Automation click on *Allow once*.

The client is a hand-written classic script registered through
`window.__ModuleLoader__`; it requires only `react`. CI rebuilds the bundle and
fails if the committed `lib/client.js` drifts from `src/`.

Read [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) before touching the slot
bridge or the state protocol, and [`CONTRIBUTING.md`](CONTRIBUTING.md) before
opening a pull request.

## Roadmap

- Batch select and move.
- Keyboard shortcuts (`Mod+K` search, `Mod+O` add workspace).
- The official directory-picking flow for *Add workspace*.
- A small settings card (seat compatibility, density, archived visibility).
- More locales (currently `en` and `zh`).

## Contributing

Issues and pull requests are welcome. Please read
[`CONTRIBUTING.md`](CONTRIBUTING.md) and
[`CODE_OF_CONDUCT.md`](CODE_OF_CONDUCT.md). Security reports go through
[`SECURITY.md`](SECURITY.md), not a public issue.

## License

[MIT](LICENSE) © 2026 Brain-XYE

## Acknowledgements

- [`KannaKuron/dsh-better-workspace`](https://github.com/KannaKuron/dsh-better-workspace)
  — for proving that the sidebar can be extended without forking DSH, and for
  the slot-ledger and context-menu seams this plugin builds on.
- The DeepSeek Harness team: `@deepseek-ai/dsh-client-ui-workspace` documents its
  slots precisely enough to make a compatible browser possible.

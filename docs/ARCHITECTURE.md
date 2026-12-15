# Architecture

This document is for people changing the code. It describes the moving parts,
the data protocol, and the invariants that keep the plugin safe to install next
to other sidebar plugins.

## Boundaries

The plugin is **UI metadata only**. It never writes session logs, `cwd`,
`workspace.json`, `AGENTS.md` or project files, and it never sends conversation
content anywhere. Its only persistent artifact is one JSON file with zone names
and session-to-zone assignments.

Two halves:

| Half | Runs in | Responsibility |
| --- | --- | --- |
| `lib/index.js` (Host) | DSH Host process | Owns `state.json`; serves one same-origin route. |
| `lib/client.js` (Client) | DSH Web UI (browser) | Renders the sidebar, edits state, talks to the Host route. |

The client half is a **hand-written classic script** loaded through
`window.__ModuleLoader__`. It requires only `react` from the host module table;
there is no bundler, no npm dependency, and no build tool beyond a
concatenation script.

## File map

```
src/pure.mjs         pure model: validateState, buildForest, groupCounts, …
src/seats.mjs        slot-ledger bridge for official row seats
src/client-body.mjs  plugin entry (apply), dictionaries, CSS, dialogs, icons,
                     catalog building, storage helpers
src/browser.mjs      SessionGroupsBrowser: the sidebar tree, rows, menus,
                     hover card, dialogs and toasts
lib/index.js         Host half: route + state file
lib/client.js        build output (generated; never edit)
scripts/build-client.mjs   concatenates pure → seats → body → browser
```

`src/pure.mjs` is imported by **both** halves, which is why it must stay free of
imports and side effects: the Host imports it as a real ES module, the client
build inlines its text (with `export` keywords stripped).

## State schema

```json
{
  "version": 1,
  "revision": 26,
  "groups": [{ "id": "g-course", "name": "课程学习", "parentId": null, "order": 0 }],
  "assignments": { "session-…": "g-course" },
  "pinnedGroupIds": ["g-course"],
  "sessionOrder": { "g-course": ["session-…"], "__loose__": ["session-…"] },
  "updatedAt": 1795788163037
}
```

- `parentId: null` means top level; depth is limited to 32.
- A session missing from `assignments` renders under the virtual **Loose** zone.
- `pinnedGroupIds` is an ordered list: earlier entries lead their siblings.
- `sessionOrder` is an optional manual order keyed by container (a zone id or
  `__loose__`); a session listed in no container falls back to recency. Values
  are validated, de-duplicated and capped; containers of removed zones are
  pruned. `__loose__` is reserved and rejected as a zone id.
- `revision` is the optimistic-lock counter. It is incremented by the Host on
  every successful write.

`validateState()` normalizes and bounds everything: ≤ 500 groups, ≤ 5000
assignments, ≤ 5000 ordered sessions, names 1–60 characters, unique ids, no
cycles, no orphan parents, prototype-pollution keys rejected, missing
`pinnedGroupIds` / `sessionOrder` default to `[]` / `{}`.

> The last rule is a trap worth remembering: because a missing field validates
> as its default, **a payload that forgets a field erases it**. Version 0.1.0
> lost every pin this way. `scripts/render-smoke.mjs` asserts that the save
> payload still carries `pinnedGroupIds`.

## Request protocol

```
GET  /api/dsh-session-zones/state            → 200 state
POST /api/dsh-session-zones/state            → 200 new state | 409 current | 400 | 413 | 500
     body: { baseRevision: number, state: {…} }
```

- The route is registered only when the `connection` service exists; without it
  the panel runs from the localStorage cache and shows "not synced".
- Reads and writes are serialized by a promise chain (`exclusive()`), so two
  concurrent requests cannot interleave a read-modify-write.
- Writes go to a temporary file in the same directory and are then `rename`d
  over the target — atomic on both NTFS and POSIX.
- Before each replace the Host copies the current state to `state.prev.json`
  (one rollback copy); a failed copy never blocks the save.
- A stale `baseRevision` returns **409 with the current state**; the client
  replaces its local copy and shows a toast. Nothing is merged silently.
- Invalid JSON or a schema failure on read renames the file to
  `state.corrupt-<timestamp>.json` and continues with an empty state. Startup
  never depends on this file.

### Migration from pre-1.0 builds

`readState()` falls back to `storages/dsh-session-groups/state.json` when the
new file is absent, and never writes to or renames the legacy file. The first
save creates `storages/dsh-session-zones/`. The client does the same for
`localStorage` (`dsh.session-groups.*` → `dsh.session-zones.*`).

## Client boot

`apply(ctx)`:

1. Registers the locale dictionaries and injects the stylesheet (`data-dsz-style`).
2. Creates a tiny mode store (`group` | `native`) and, while it is `group`,
   registers the browser into `sidebar.workspaces` with `priority: -100` and
   disposes that registration when the mode changes or the plugin unloads.
   **Startup always resolves to `group`**; the stored view mode is not read, so
   a restart returns to the zones sidebar.
3. Registers two `contextMenus` contributions (session and workspace targets).
4. Registers the footer entry in `sidebar.footer.action`.

The browser component subscribes to `ctx.workspaces.list` and
`ctx.sessions.list` through `useSyncExternalStore`, builds a flat catalog of
rows, and groups them into one **global** tree: zones are global metadata, the
unassigned rows of every workspace share one `Loose` container, and workspaces
are managed through the menu behind the sidebar title (and used to choose the
workspace of a newly created session).

## Render tree

```
header: workspace menu | sync dot | + (top-level zone) | archived | collapse/expand | Actions
search box
├── zone (recursive, arbitrary depth)
│   ├── zone row (chevron, folder, name, pin mark, count, actions)
│   └── session row × n
├── Loose zone (unassigned sessions of every workspace)
└── Archived section (flat, only when the filter is on)
```

Session row structure mirrors the official row:

```
[16px leading cell] [title] [resting: time + trailing seats] [action strip]
```

- The **leading cell** shows the plugin's own status dot for pending / running /
  unread sessions, and mounts the official `sidebar.session.row.leading`
  occupants otherwise. This matches the official contract, which states that a
  higher-priority state replaces the seat with the status dot for that row.
- The **resting strip** hides while the row is hovered (CSS), and the **action
  strip** appears instead: official `contextMenu.button` factory (when the host
  provides it) or a fallback `…` button, then *Move to zone*, then the official
  `sidebar.workspaces.session.row.action` occupants.
- Clicks inside the action strip do not open the session.

## Search

`parseSearchTokens()` splits the input on ASCII/full-width whitespace,
lower-cases, de-duplicates and caps at 5 keywords. Every keyword must match the
title, the Session ID, the conversation content (one `ctx.sessions.search(token)`
per keyword, debounced 250 ms, results intersected) or — when every keyword
matches a zone name — that zone and its descendants. Highlighting is done by
`highlightText()`; a content-only hit shows the returned snippet under the
title. Title/ID matching stays instant; unresolved content searches only widen
the visible set when they answer.

## Ordering and drag and drop

- Zones keep the numeric `order` field. Sessions use `sessionOrder` lists.
- `insertRelative(list, movedId, targetId, 'before' | 'after')` and
  `applyGroupOrder(groups, draggedId, parentId, orderedIds)` are pure and tested.
- A session drop on a session row inserts it before/after that row (moving the
  assignment when the target is in another zone). A drop on a zone row assigns
  it to that zone; a drop on Loose unassigns it.
- A zone drop on the top/bottom quarter of a zone row reorders it under the
  target's parent (cross-parent moves allowed); the middle half nests it as the
  target's child. `wouldCycle()` refuses dropping a zone into its own subtree.
- Pinned rows always sort before unpinned siblings; within the unpinned band the
  manual order applies, then `updatedAt` / name.
- `dragRef` holds the authoritative drag payload (browser `dataTransfer` is not
  readable during `dragover`); the source row gets `is-dragging`, the drop
  target gets `is-drop-into` or a fixed 2px `.dsz-drop-line`. The cursor is
  `pointer` on hover and `grabbing` while a row is pressed or dragged.
- Session drags also speak DSH's official cross-plugin protocol: `dragstart`
  writes `application/x-dsh-session` (Session id) plus the `text/plain` fallback
  and the private `text/x-dsz-session` type, sets `effectAllowed = 'copyMove'`,
  and must bubble to the document. The official `dsh-client-ui-reference`
  (composer reference) and `dsh-client-ui-subagent` (open in right sidebar)
  plugins both listen there; stopping propagation or writing only the private
  type silently disables them. Blank and archived rows are not draggable.
- The drag image is an off-screen clone inside `.dsz-drag-preview`, removed by
  `dragend`; if `setDragImage` is rejected the native image remains.

## Official integration points

| Surface | Mechanism | Failure mode |
| --- | --- | --- |
| Context menus | `ctx.contextMenus.open(target)` + `register()` contributions | Missing contribution: fewer menu items only |
| Row seats | Read `ctx.slots.entries(name)`, mount `entry.component` with `entry.inject()`'s face | Missing seat: that decoration disappears |
| Status | Standard `useSessionStatus` prop | Falls back to `row.running` |
| Section scroll | `useSectionScroller()` prop when present | Plain scroll container |
| Search | `ctx.sessions.search(query, signal)` | Title-only filtering |
| Session drag targets | `application/x-dsh-session` on `dragstart` + event bubbling | Official reference / right-sidebar targets do not appear |

The seat bridge (`src/seats.mjs`) is the riskiest part of the plugin: it reads
the slot ledger's internal entry shape. Every occupant is wrapped in its own
error boundary and a missing/throwing entry only loses that one decoration.
The official contracts live in
`@deepseek-ai/dsh-client-ui-workspace/src/client/contract/slots.ts`; read it
before changing row structure.

## Failure isolation

- `BrowserBoundary` wraps the whole browser: a render crash shows one error line
  instead of an empty sidebar.
- `SeatBoundary` wraps each seat occupant.
- The Host `apply()` performs no top-level I/O and never throws; a failed route
  registration only logs a warning.
- Network or route failures leave the panel usable from cache with an explicit
  "not synced" indicator.

## Startup layout

A one-shot effect (`startupLayoutRef`) writes the collapsed map once per mount:

```
LOOSE_ID            → expanded
every zone          → collapsed
'__archived__'      → collapsed
```

User expansions are kept in memory and persisted to `localStorage`, but the next
mount applies the deterministic layout again. This is intentional: the sidebar
should look the same every morning, with only the Loose zone open.

## Build pipeline

`scripts/build-client.mjs` reads `pure.mjs` (stripping `export`), `seats.mjs`,
`client-body.mjs` and `browser.mjs` in that order, wraps them in the module
loader factory, and writes `lib/client.js`. There is no minification and no
transpilation: the output is meant to be readable and reviewable. CI rebuilds
and fails if the committed bundle differs from `src/`.

## Tests

| Command | Covers |
| --- | --- |
| `npm run check` | Both output files parse |
| `npm test` | `pure.test.mjs` (22 cases: validation, cycles, ordering, pruning, search tokens, order helpers) and `host.test.mjs` (round-trip, 409, corrupt file, legacy migration, sessionOrder + rollback copy) |
| `npm run smoke` | Module-loader registration set, plus a real one-pass render of the sidebar component against a hook shim and fake HOST snapshots; checks the official session drag payload, bubbling, and blank-row gating |

`render-smoke.mjs` also renders a second time with the current `localStorage`
keys, so both the migrated and the fresh-install paths are exercised. It cannot
see CSS layout or hit targets; those need a manual check in the app.

## Upgrading DSH

1. Read the official `contract/slots.ts` and `Rows.tsx` diffs for the sidebar
   package.
2. `npm run verify`.
3. In the app: zones view renders, row seats appear, hover card shows cost
   detail, context menus contain both official and zone items, *Native* still
   restores the official list, and disabling the plugin leaves no residue.
4. Record the tested version in `package.json` (`engines.dsh`) and in the README
   compatibility table; add a `CHANGELOG.md` entry.

Verified against DSH Desktop `0.3.0-rc.2` (previous baseline `0.2.2-rc.5`); the
sidebar seat slots, `sidebar.footer.action` and `sidebar.settings` contracts
were re-read from that installation before shipping 1.1.0. The
`application/x-dsh-session` payload, drop-target listeners and drag preview were
re-read from the same installation before shipping 1.1.1.

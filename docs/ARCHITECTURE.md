# Architecture

This document is for people changing the code. It describes the moving parts,
the data protocol, and the invariants that keep the plugin safe to install next
to other sidebar plugins.

## Boundaries

The plugin is **UI metadata only**. It never writes session logs, `cwd`,
`workspace.json`, `AGENTS.md` or project files, and it never sends conversation
content anywhere. Its only Host-persisted artifact is one JSON file with zone
names and session-to-zone assignments; the state directory also contains
automatic rollback copies. Browser-only preferences (expanded branches and the
attention switch) live in localStorage and never enter the model or the state
file. No other application data is touched.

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
src/attention.mjs    Client completion/approval attention: status reducer, sound
                     synth, native bridge client, fallback overlay components
src/client-body.mjs  plugin entry (apply), dictionaries, CSS, dialogs, icons,
                     catalog building, storage helpers
src/browser.mjs      SessionGroupsBrowser: the sidebar tree, rows, menus,
                     hover card, dialogs and toasts
lib/index.js         Host half: state route + native attention route
lib/attention-native.js  Host native bridge: temp payload/results, per-window
                     PowerShell launcher, PID lifetime, action queue
assets/attention-launcher.ps1  Start-Process launcher that reports the window PID
assets/attention-window.ps1    standalone topmost black WPF notice, 10 s timer
lib/client.js        build output (generated; never edit)
scripts/build-client.mjs   concatenates pure → seats → attention → body → browser
```

`src/pure.mjs` is imported by **both** halves, which is why it must stay free of
imports and side effects: the Host imports it as a real ES module, the client
build inlines its text (with `export` keywords stripped).

## State schema

```json
{
  "version": 2,
  "revision": 26,
  "groups": [{ "id": "g-course", "name": "课程学习", "parentId": null, "order": 0 }],
  "assignments": { "session-…": "g-course" },
  "pinnedGroupIds": ["g-course"],
  "hiddenGroupIds": [],
  "sessionOrder": { "g-course": ["session-…"], "__loose__:ws-1": ["session-…"] },
  "updatedAt": 1795788163037
}
```

- `parentId: null` means top level; depth is limited to 32.
- A session missing from `assignments` renders under the temporary area of its
  own workspace, stored as container `__loose__:<workspaceId>`. The legacy
  global `__loose__` key is still accepted and is split by workspace after the
  first load; unknown workspace entries stay in the legacy key as a fallback.
- `pinnedGroupIds` is an ordered list: earlier entries lead their siblings.
- `hiddenGroupIds` is a list of folders hidden from the plugin sidebar; hiding a
  folder hides its descendants too. It does not touch DSH's archived sessions.
- `sessionOrder` is an optional manual order keyed by container (a zone id, a
  per-workspace Loose key, or the legacy `__loose__`); a session listed in no
  container falls back to recency. Values are validated, de-duplicated and
  capped; containers of removed zones are pruned. The exact legacy `__loose__`
  key is reserved as a zone id; the `__loose__:` prefix is used for
  per-workspace containers.
- `revision` is the optimistic-lock counter. It is incremented by the Host on
  every successful write.

`validateState()` normalizes and bounds everything: ≤ 500 groups, ≤ 5000
assignments, ≤ 5000 ordered sessions, names 1–60 characters, unique ids, no
cycles, no orphan parents, prototype-pollution keys rejected, missing
`pinnedGroupIds` / `hiddenGroupIds` / `sessionOrder` default to `[]` / `[]` /
`{}`. Input with version 1 is migrated to version 2 automatically; unsupported
versions are rejected.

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
  the panel shows the localStorage cache as read-only and marks it "not synced".
- Reads and writes are serialized by a promise chain (`exclusive()`), so two
  concurrent requests cannot interleave a read-modify-write.
- Writes go to a temporary file in the same directory and are then `rename`d
  over the target — atomic on both NTFS and POSIX.
- Before each replace the Host copies the current state to `state.prev.json` and
  writes a timestamped copy under `backups/` (the newest 12 are kept); backup
  failures never block the save.
- A stale `baseRevision` returns **409 with the current state**; the client
  replaces its local copy and shows a toast. Nothing is merged silently.
- Invalid JSON or a schema failure on read renames the file to
  `state.corrupt-<timestamp>.json`; the Host then restores the newest valid
  timestamped backup, falling back to `state.prev.json`, and only starts empty
  when no valid copy exists. Startup never depends on this file.
- Reading a version 1 state migrates it and writes the version 2 copy
  automatically. POSTs must declare the current state version; a stale client
  gets `400` so it cannot erase fields it does not know.

### Migration from pre-1.0 builds

`readState()` falls back to `storages/dsh-session-groups/state.json` when the
new file is absent, and never writes to or renames the legacy file. It backs the
legacy bytes up and creates the migrated `storages/dsh-session-zones/state.json`
automatically. The client does the same for `localStorage`
(`dsh.session-groups.*` → `dsh.session-zones.*`).

## Client boot

`apply(ctx)`:

1. Registers the locale dictionaries and injects the stylesheet (`data-dsz-style`).
2. Creates a tiny mode store (`group` | `native`) and, while it is `group`,
   registers the browser into `sidebar.workspaces` with `priority: -100` and
   disposes that registration when the mode changes or the plugin unloads.
   **Startup always resolves to `group`**; the stored view mode is not read, so
   a restart returns to the zones sidebar.
3. Registers three `contextMenus` contributions (session, workspace and
   `dsh-session-zone` targets). The folder target is what makes right-click work
   on a zone row.
4. Registers the footer entry in `sidebar.footer.action`.
5. Creates the attention controller and keeps its `shell.overlay` occupant
   mounted in both grouped and native sidebar modes. It is switched from
   *Actions* and defaults to off; its only persisted value is localStorage.
   A second `shell.overlay` occupant (`session-zones.help`) displays the usage
   guide from a small `group` store; it uses a viewport-fixed backdrop and
   normal-sized dialog text and closes on button, backdrop or Escape.

The browser component subscribes to `ctx.workspaces.list` and
`ctx.sessions.list` through `useSyncExternalStore`, builds a flat catalog of
rows, and groups them into one **global** tree: zones are global metadata, and
unassigned rows are grouped into one temporary area per workspace keyed by
`__loose__:<workspaceId>` and labelled with the workspace name. A user-created
folder that happens to be called `临时区` remains a normal zone. Workspaces are
managed through the menu behind the sidebar title (and used to choose the
workspace of a newly created session).

## Completion and approval attention

`src/attention.mjs` subscribes directly to the official
`ctx.uiSession.sessionStatus` observable and derives presentation state. The
Client never writes reading records, approval policy or Host state. On Windows
Desktop it mirrors the visible entries to a native companion through a narrow
same-origin route, as described below.

- **Completion:** the official `running` transition ending together with
  `completionUnread` identifies a new completed turn. The two values can arrive
  in separate publications, so running→idle arms a short marker that the later
  unread edge consumes. The marker survives unrelated status publications and
  is dropped only by a new running turn, a real unread→read change or its short
  expiry. An unread edge without a marker (such as a manual *Mark unread*)
  stays silent; if a manual mark falls inside the short pairing window right
  after an unread-suppressed turn, the status table cannot tell the two apart.
  A second completed turn while already unread increments one
  completion card's count and emits another alert; the count survives expiry
  of the card until the Session is actually read.
- **Approval:** each card holds the exact `pendingInteraction` object, keyed by
  session id plus the official request key. `PendingApproval.answer('allowed-once' | 'rejected')`
  is the only decision path, guarded by object identity and `answerable`. A
  replaced, withdrawn or answered request cannot be reached from an old card.
  Dismissing only hides the local card; it never rejects or answers.
  The official status table exposes only the highest-priority pending
  interaction per Session. An approval temporarily hidden by a question is
  therefore removed from view; its request object is remembered so that its
  return is quiet and a prior dismissal stays dismissed until the request is
  really settled.
- **Lifetime and visibility:** every entry — completion or approval — has a
  10,000 ms timer. Expiry calls the same `dismiss` path as *Later*: it only hides
  the local reminder (and records an approval id as ignored until that request
  settles); it never rejects or answers. On Windows Desktop, a successful
  capability probe makes the native topmost window the visible reminder and
  suppresses both the root overlay and browser Notifications. If the native
  bridge is unavailable, the previous in-app stack plus background Web
  Notification remain as the fallback. The Client polls native results only
  while entries exist; there is no busy polling after all windows are gone.
- **Concurrency:** entries are identified independently and retained; a new
  event never overwrites an earlier window. Simultaneous events coalesce one Web
  Audio cue and each approval keeps its own request object. Successful
  answering ignores the answered id until the official pending snapshot drops
  it, so an intermediate snapshot cannot recreate the card. A burst of
  simultaneous completions keeps separate entries, native windows and pending
  reveal ids.
- **Native window:** `lib/attention-native.js` registers
  `/api/dsh-session-zones/attention` through `connection.fetch`. `show` writes a
  UTF-8 payload under the process temp directory and starts a short-lived
  PowerShell launcher; the launcher calls `Start-Process` for the real
  PowerShell/WPF script and writes that process's PID to a local file. The
  window script is ASCII-only (`assets/attention-window.ps1`) and receives all
  localized text through the JSON payload. It draws a black rounded window
  440 DIPs wide with `SizeToContent=Height`, so both completion and approval
  windows shrink to their actual content instead of keeping a fixed empty
  bottom. `MaxHeight` is bounded to the work area.
- **Placement and stacking:** the WPF window positions itself after the Loaded
  layout pass, when `ActualHeight` is final. A per-machine named Mutex
  serializes placement. The window enumerates other visible windows titled
  `DSH Session Zones Alert`, converts their physical pixel top values to DIPs
  through its own `CompositionTarget.TransformFromDevice`, and places its new
  bottom 12 DIPs above the highest one; with none it uses 18 DIPs above the
  primary `WorkArea` bottom. Left is 18 DIPs from that work area's right edge.
  Host payloads carry no fixed height or stacking offset, so using the real
  Window rectangle keeps windows with different actual heights from
  overlapping. `Topmost=true`, `ShowActivated=false` and `ShowInTaskbar=false`
  remain set; the window starts transparent and off-screen until this
  placement is applied.
- **Scrolling:** the window Resources override the `ScrollBar` template with an
  8 DIP transparent track, rounded dark-gray thumb and no arrow buttons. The
  reason and command ScrollViewers use `Auto`, so there is no white Windows
  scrollbar and no bar at all when content fits its capped area. Text still
  wraps; a capped area is the only case where the dark thumb appears.
- **Countdown:** one 33 ms `DispatcherTimer`, driven by a `Stopwatch` from
  Loaded, both updates the countdown and fires the timeout. A 3 DIP rounded
  track follows the bottom of the card; its accent-colored fill is a
  `ScaleTransform` shrinking linearly from 1 to 0 over `timeoutMs` (default
  10,000 ms). When remaining time reaches zero it calls `Write-Result
  'timeout'`; the bar and the automatic close cannot drift apart because they
  share that clock. Clicking any action or the close control stops the same
  timer immediately.
- **Native lifecycle:** each WPF window owns that timer and its 10-second
  lifetime. Clicking *Allow once*, *Reject*, *Details*, *View* or the close
  control writes one JSON result file and closes. Every Host route call first
  collects those files; a window whose PID disappeared without a result
  becomes a `lost` action. `dismiss` and the *Actions* switch off terminate the
  recorded PID; `dispose` deliberately does not kill windows, because the
  window process must outlive DSH if it closes normally. The launcher must not
  use `DETACHED_PROCESS`: in this Windows/PowerShell combination that makes
  `ShowDialog()` return immediately and loses the window. `Start-Process`
  gives the visible process its own lifetime, verified to remain visible after
  both the Node parent and DSH exit.
- **Action routing:** the Client maps `allowed-once`/`rejected` to
  `answerApproval` on the same old entry. `details` and `view` dismiss the
  reminder and call `uiWorkspace.openSession(id)`. `dismiss`, `timeout` and
  `lost` only dismiss. The window id, official request key and request object
  must all still match, so a stale native window cannot decide a replacement.
- **Reveal:** `pendingReveal` accumulates session ids until the grouped browser
  is ready to resolve them; an unassigned Session whose workspace list has not
  arrived yet stays queued instead of being consumed as the fallback bucket.
  `revealKeysForSession()` maps each session to its ancestor
  zones, or its workspace's temporary-area key. The browser sets only those
  `collapsed` keys to `false`. Hidden branches return no keys; archived sessions
  are filtered out. The reveal never changes selection or focus.
- **Fallback and privacy:** new approvals already waiting when the feature is
  enabled or the page loads appear quietly without a sound; completion history
  and already unread sessions are never replayed. If the native bridge is
  absent, old Client or non-Windows, the in-app/Web Notification path remains;
  only there do browser notifications carry a generic title and session name.
  Native windows display the local request details, use only temp files for
  payload/results and never open a port or call the network. They are Windows
  only and anchor to the primary screen's WorkArea.

## Render tree

```
header: workspace menu | sync dot | + (top-level zone) | archived | collapse/expand | Actions
search box
├── zone (recursive, arbitrary depth)
│   ├── zone row (chevron, folder, name, pin mark, count, actions)
│   └── session row × n
├── temporary area × workspace (unassigned sessions of that workspace)
└── Archived section (flat, only when the filter is on)
```

Hidden folders are skipped together with their descendants unless
*Actions → Show hidden folders* is on; when shown, their rows are dimmed and
carry a `Hidden` mark. While hidden, their sessions are excluded from search and
counts and from the archived section.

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
the visible set when they answer. Sessions assigned to a hidden folder are not
searchable until *Show hidden folders* reveals that branch.

## Ordering and drag and drop

- Zones keep the numeric `order` field. Sessions use `sessionOrder` lists.
- `insertRelative(list, movedId, targetId, 'before' | 'after')` and
  `applyGroupOrder(groups, draggedId, parentId, orderedIds)` are pure and tested.
- A session drop on a session row inserts it before/after that row (moving the
  assignment when the target is in another zone). A drop on a zone row assigns
  it to that zone; a drop on a workspace's temporary area unassigns it only when
  the dragged session belongs to that same workspace. Cross-workspace drops into
  a temporary area are refused because sessions never move between workspaces.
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

## Folder menu, hiding and deletion

- Folder rows call `ctx.contextMenus.open({ kind: 'dsh-session-zone', ... })`. A
  contribution registered for that target supplies new nested folder, new
  session, pin/unpin, rename, hide/unhide and delete.
- `hiddenGroupIds` is plugin-only view state. Hiding does not move, archive or
  delete sessions; unhiding restores the branch at its original position. The
  toggle lives in the *Actions* menu and defaults to off.
- Deleting a folder first computes the folder subtree and the sessions assigned
  to it. The confirmation dialog shows counts; when a session is active, its
  action becomes *Stop & archive*.
- The plugin calls the official `ctx.workspaces.archiveSession(sessionId)` for
  each non-archived session. Only after every call succeeds does it remove the
  folder records, assignments, pins and hidden flags. Running work can make the
  official API refuse; the dialog then promotes itself to the stop-and-archive
  confirmation. Already archived sessions are skipped.
- Archived sessions become visible under *Show archived* via DSH's own state.
  Since the folder structure is gone, unarchiving later returns them to their
  workspace's temporary area.

## Official integration points

| Surface | Mechanism | Failure mode |
| --- | --- | --- |
| Context menus | `ctx.contextMenus.open(target)` + `register()` contributions | Missing contribution: fewer menu items only |
| Row seats | Read `ctx.slots.entries(name)`, mount `entry.component` with `entry.inject()`'s face | Missing seat: that decoration disappears |
| Status | Standard `useSessionStatus` prop | Falls back to `row.running` |
| Section scroll | `useSectionScroller()` prop when present | Plain scroll container |
| Search | `ctx.sessions.search(query, signal)` | Title-only filtering |
| Session drag targets | `application/x-dsh-session` on `dragstart` + event bubbling | Official reference / right-sidebar targets do not appear |
| Folder context menu | Registered `dsh-session-zone` contribution through `ctx.contextMenus` | Right-click has no plugin actions |
| Folder delete archive | `ctx.workspaces.archiveSession(id, { stopActivity })` | Folder is kept and the failure is reported |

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
- Network or route failures leave the panel visible from cache with an explicit
  "not synced" indicator, but edits are not committed until the Host answered
  successfully, so an empty cache can never overwrite a real Host state.

## Startup layout

A one-shot effect (`startupLayoutRef`) writes the collapsed map once per mount:

```
each __loose__:<ws> → expanded
every zone          → collapsed
'__archived__'      → collapsed
```

User expansions are kept in memory and persisted to `localStorage`, but the next
mount applies the deterministic layout again. This is intentional: the sidebar
should look the same every morning, with the workspace temporary areas open.
When attention is enabled, each new unread completion consumes one pending
reveal batch and opens only its own ancestor path; a completed late alert does
not survive the next mount because the controller only reveals new events.

## Build pipeline

`scripts/build-client.mjs` reads `pure.mjs` (stripping `export`), `seats.mjs`,
`attention.mjs` (stripping `export`), `client-body.mjs` and `browser.mjs` in
that order, wraps them in the module loader factory, and writes `lib/client.js`.
There is no minification and no transpilation: the output is meant to be
readable and reviewable. CI rebuilds and fails if the committed bundle differs
from `src/`.

## Tests

| Command | Covers |
| --- | --- |
| `npm run check` | Host entries, native bridge and the generated Client bundle parse |
| `npm test` | `pure.test.mjs` (28 cases: validation, cycles, ordering, pruning, search tokens, order helpers, state v1→v2 migration, hidden-folder helpers, loose-order split, reveal paths), `host.test.mjs` (8 cases), `attention.test.mjs` (30 cases: completion edges, delayed unread across unrelated publications, simultaneous completions and approvals, request identity, stale cards, higher-priority suppression, error retry, dismissal, ten-second expiry for both kinds, continuing counts, native probe/action/timeout routing, switch and permission fallback) and `attention-native.test.mjs` (8 cases: launcher args, payload bounds, no fixed window heights, result queue and polling, lost/timeout results, PID dismissal, duplicate-id replacement, unsupported platform) |
| `npm run smoke` | Module-loader registration set, root attention/usage-guide overlay registration, and a real render of the sidebar and attention overlay against a hook shim and fake Host snapshots; checks session drag, per-workspace Loose areas, folder context menu target, hidden-folder defaults, approval card and one-shot answer, completion card and expiry |

`render-smoke.mjs` also renders a second time with the current `localStorage`
keys, so both the migrated and the fresh-install paths are exercised. It cannot
see actual desktop composition, OS focus behavior or audio playback. Those were
checked separately on Windows with real PowerShell/WPF windows: visual placement
in the lower-right black card, content-fit height, two windows of different
heights stacking without overlap, dark thin scrollbar only in an overflowed
command, the depleting countdown bar, visibility after the Node parent exited,
a real *Allow once* invocation returning `allowed-once`, and the window closing
at its timeout. The installed DSH Host still has to be restarted once to load
any changed Host files.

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
re-read from the same installation before shipping 1.1.1. The context-menu
target contract and `ctx.workspaces.archiveSession` were re-read before
shipping 1.2.0.

The local (not yet uploaded) attention layer was implemented against DSH Desktop
`0.3.0-rc.5`: `@deepseek-ai/dsh-client-ui-session-status` supplied
`completionUnread` / `completionFailed` / `pendingInteraction`, the approval
package supplied `PendingApproval.answer()`, the layout package declared the
root `shell.overlay` slot, and the desktop main process allowed non-media
permission requests. These are version-specific contracts and should be
re-read before the next public release.

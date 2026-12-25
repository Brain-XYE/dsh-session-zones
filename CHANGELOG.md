# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project
adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased] — local experiment, not published

### Added

- **Completion and authorization alerts.** A new *Actions* toggle, off by
  default, turns official unread completions and pending approval requests into
  synthesized chimes and independent Windows desktop notices. Each notice is a
  black, always-on-top PowerShell/WPF window anchored to the bottom-right of
  the primary work area, in its own process: minimizing or quitting DSH does
  not remove it. Every notice disappears after ten seconds without a response;
  timeout, *Later* and dismissal never answer or reject the request. An approval
  offers *Allow once*, *Reject* and *Details* through the exact official
  `PendingApproval` object. Completed conversations that are still unread
  auto-expand their ancestor folder path once without selecting a session,
  switching out of the native sidebar or revealing hidden folders. A single
  restart of DSH Desktop is required to load the new Host bridge route; without
  the bridge the previous in-app and browser-notification fallback remains.
- **Deterministic concurrent handling.** Simultaneous sessions keep separate
  entries, native windows stacked upward, request objects and notification
  identities; completed turns for the same session update one card's count.
  Stale, withdrawn, already answered or replaced approvals can no longer act,
  failed decisions never retry automatically, and a burst of events coalesces
  one Web Audio cue. The switch and pending reveal batch never alter Host state,
  unread records or permission policy.
- **Native notice polish.** The WPF windows now use `SizeToContent=Height`, so
  short requests no longer leave a large empty black footer. Overflow boxes use
  a custom 8-DIP dark rounded scrollbar instead of the white Windows default.
  A thin accent countdown line at the bottom shrinks over the full remaining
  lifetime; the timer and progress share one Stopwatch-backed clock. The default
  lifetime stays 10,000 ms for completion and approval notices. Each window
  positions itself from its actual height above other alert windows (serialized
  by a named Mutex), so notices of different heights stack without overlap.

### Changed

- **Usage guide moved out of the sidebar.** The *Actions* → *Usage guide*
  dialog now mounts through a root `shell.overlay` instead of rendering inside
  the narrow sidebar. It is a centered dialog up to 760px wide with normal
  reading text (14px body, 20px title), a viewport-limited height with internal
  scrolling, and a dimmed backdrop. It closes from the button, a backdrop
  click or Escape, and keeps keyboard focus inside until dismissed.

### Notes

- This entry is a local-only experiment; it was not pushed, tagged or released.
  It depends on DSH `0.3.0-rc.5` contracts and has not yet received a
  browser-release verification pass.

## [1.2.0] - 2026-12-20

### Added

- **Per-workspace temporary areas restored.** Unassigned sessions now appear in
  one Loose area per workspace, labelled with the workspace name, instead of all
  being merged into a single global Loose. A user-created folder whose name is
  also `临时区` stays an ordinary folder. The legacy global Loose order is split
  automatically into per-workspace order lists once workspace membership is
  known.
- **Folder context menu.** Right-clicking a zone opens the official
  `ctx.contextMenus` through a new `zone` target. It offers new nested folder,
  new session, pin/unpin, rename, hide/unhide and delete.
- **Hidden folders.** *Hide folder* removes a folder and its whole branch from
  the sidebar without moving, archiving or deleting anything. *Actions* has a
  *Show hidden folders* toggle (off by default); in that state hidden rows are
  shown dimmed and their context menu offers *Unhide folder*.
- **Delete folder archives its sessions.** Deleting a folder now removes the
  folder structure and archives all conversations inside through DSH's native
  archive API. The confirmation shows the affected counts; running
  conversations require a separate *Stop & archive* confirmation. The folder is
  removed only after every archive succeeds. Archived conversations remain
  recoverable from *Show archived*; because the folder is gone they return to
  their workspace's temporary area.
- **Automatic upgrade safety.** Host state version 2 migrates version 1
  automatically, preserving groups, assignments, pins and order. Timestamped
  backups (newest 12) plus `state.prev.json` are kept before writes and
  migrations; a corrupt current file restores the newest valid backup
  automatically. Stale clients are rejected instead of being allowed to clear
  new fields, and the client stays read-only until the matching Host answered.

### Fixed

- Upgrading from 1.0 removed the per-workspace temporary areas and mixed their
  sessions into one global Loose, losing the old grouping/order. The current
  migration restores those areas and their ordering automatically.

## [1.1.1] - 2026-12-15

### Added

- **Drag a session into a composer.** Session rows now carry DSH's official
  `application/x-dsh-session` drag payload and allow both `copy` and `move`, so
  the official reference drop target appears over each composer and releasing
  inserts the canonical Session reference. The same payload lets a session be
  dropped on the right sidebar to open it there. A `text/plain` fallback is
  included for other drop targets.
- **Official drag preview and drag gating.** Rows use an off-screen, opaque,
  rounded drag copy like the official list. Blank and archived rows are no
  longer draggable, matching the official session list.

### Fixed

- Dragging a session from the zones sidebar did not activate DSH's
  session-reference or right-sidebar drop targets: dragstart stopped
  propagation and only the plugin's private `text/x-dsz-session` type was
  written.

## [1.1.0] - 2026-12-15

### Added

- **Global single tree.** Zones are rendered once instead of inside every
  workspace, and a single top-level `Loose` bucket collects the unassigned
  sessions of every workspace. A fresh install therefore shows all existing
  sessions in one place, ready to be dragged into newly created zones.
- **Workspace menu.** The sidebar title opens a menu with new sessions per
  workspace, add workspace and a workspace manager (new session, add, official
  rename/delete menu). Workspace rows are no longer part of the tree.
- **Actions menu.** One header button groups *Export zones (backup)*, *Import
  zones (restore)* and the built-in *Usage guide*. Import validates the file and
  shows a preview (zones, assignments, unknown sessions, what will be replaced)
  before writing; the Host keeps the previous state as `state.prev.json`.
- **Manual ordering.** Drag sessions to reorder within any zone (or across
  zones); drag zones to reorder siblings, move to another parent, or nest them.
  Insertion lines, drop-into highlights, cycle protection and new `sessionOrder`
  lists persist in the Host state and survive export/import.
- **Keyword search.** Space-separated keywords are AND-ed across title, Session
  ID, content (`ctx.sessions.search` per keyword) and zone names; matches are
  highlighted and content hits show a snippet under the title.
- **Rollback copy.** The Host copies the previous state to `state.prev.json`
  before every write.

### Changed

- Rows keep a `pointer` cursor on hover; the `grabbing` cursor appears only
  while a row is pressed or dragged.
- The footer Native/Zones entry is a self-contained 32px chip matching official
  footer actions, independent of other plugins' footer CSS.
- `engines.dsh` widened to `>=0.2.2-rc.5 <0.4.0` (verified on `0.3.0-rc.2`).

### Fixed

- Duplicate `Loose` buckets and duplicated zone trees when several workspaces
  exist.
- Footer toggle placement shifting when another plugin (`dsh-all-usage`,
  `dsh-cost-meter`) changes the footer action row.

### Removed

- The separate import/export header icons; both live in the Actions menu now.

## [1.0.0] - 2026-11-28

First public release. The plugin had been developed privately as
`@local/dsh-session-groups`; this release renames it to `dsh-session-zones`,
adds the packaging, tests and documentation a public project needs, and keeps
existing installations working.

### Added

- **Nested zones.** Any depth (up to 32 levels), created from a group row's `+`
  menu, a workspace row's `+` menu, the workspace context menu, or the header
  button. Empty zones are first-class citizens.
- **Zone pins.** Pinning a top-level zone moves it to the front of its
  workspace; pinning a nested zone moves it to the front of its siblings.
  Pinning a session automatically pins the whole chain of zones that contains
  it.
- **Loose zone.** Every session without an assignment appears under a virtual
  `Loose` bucket; dragging a session onto it removes the assignment. Deleting a
  zone moves its sessions (and its nested zones' sessions) to `Loose` — sessions
  are never deleted.
- **Native integration.** Session and workspace context menus are the official
  ones (`ctx.contextMenus`); this plugin only contributes *Move to zone…*,
  *Remove from zone*, *New top-level zone* and *New session in this workspace*.
- **Official row seats.** The row mounts the occupants of
  `sidebar.session.row.leading`, `sidebar.session.row.trailing` and
  `sidebar.workspaces.session.row.action` from the slot ledger, so official
  pin/archive buttons, schedule badges and third-party decorations such as
  `dsh-cost-meter` keep working.
- **Hover card.** After 800 ms the row shows title, working directory, relative
  time, the `sidebar.session.row.hover` occupants (cost breakdowns) and a status
  line.
- **Search.** Title and Session ID filtering are immediate; conversation content
  is matched through `ctx.sessions.search` with a 250 ms debounce.
- **Archive filter, import/export, native fallback.** The footer button toggles
  between the zones sidebar and the official browser without touching the
  installation.
- **Host state store.** `$DSH_HOME/storages/dsh-session-zones/state.json` is
  written atomically, guarded by a `revision` optimistic lock (409 on a stale
  write), with corrupt-file quarantine and a localStorage read cache.
- **Deterministic startup layout.** Workspaces and `Loose` start expanded, every
  zone starts collapsed, archived starts collapsed.

### Changed

- Package, bundle id, locale namespace, HTTP route, storage directory and
  `localStorage` keys renamed from `dsh-session-groups` to `dsh-session-zones`;
  CSS classes use the `dsz-` prefix.
- Session rows now follow the official structure: leading cell → title →
  resting strip (time + trailing seats) → action strip (menu trigger, *Move to
  zone*, official row actions). The resting strip hides while the row is
  hovered, as in the official browser.

### Fixed

- Saving any change cleared every zone pin, because the `POST` payload omitted
  `pinnedGroupIds` and the Host validated the missing field as "no pins". The
  payload now carries it, and a smoke assertion guards the field.

### Migration

Installs upgraded from a pre-1.0 development build keep their data:

- `$DSH_HOME/storages/dsh-session-groups/state.json` is read once when the new
  directory is absent. The old file is never written or renamed; the first save
  lands in `dsh-session-zones/`.
- `dsh.session-groups.cache.v1` and `dsh.session-groups.view.v1` in
  `localStorage` are read as a fallback, then written under the new keys.
- The pre-1.0 bundle name `@local/dsh-session-groups` must be removed from the
  profile before installing `dsh-session-zones`; two bundles cannot occupy
  `sidebar.workspaces` at the same time.

[1.2.0]: https://github.com/Brain-XYE/dsh-session-zones/releases/tag/v1.2.0
[1.1.1]: https://github.com/Brain-XYE/dsh-session-zones/releases/tag/v1.1.1
[1.1.0]: https://github.com/Brain-XYE/dsh-session-zones/releases/tag/v1.1.0
[1.0.0]: https://github.com/Brain-XYE/dsh-session-zones/releases/tag/v1.0.0

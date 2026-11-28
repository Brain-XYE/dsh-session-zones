# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project
adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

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

[1.0.0]: https://github.com/Brain-XYE/dsh-session-zones/releases/tag/v1.0.0

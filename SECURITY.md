# Security policy

## Supported versions

Only the latest release receives security fixes. The plugin is a UI extension:
it never sends session content anywhere, and its only network surface is the
loopback route it registers with the DSH host.

## Reporting a vulnerability

Please **do not** open a public issue for a security problem. Use GitHub's
private reporting instead:

1. Go to the repository's **Security** tab.
2. Choose **Report a vulnerability**.
3. Describe the impact, the affected version, and a reproduction if you have
   one.

You can expect an acknowledgement within a few days. If the report is valid we
will publish a fix and credit you in the release notes unless you prefer to stay
anonymous.

## Scope and data handling

- The plugin stores only UI metadata (zone names, a `sessionId → zoneId` map and
  pinned zone ids) in `$DSH_HOME/storages/dsh-session-zones/state.json`.
- It does not read, copy or transmit conversation content. The search box calls
  the host's own `ctx.sessions.search` and only keeps the returned session ids in
  memory.
- It never writes to session logs, `cwd`, `workspace.json` or `AGENTS.md`.
- The HTTP route it registers is same-origin and inherits the host's
  authentication; it exposes no filesystem paths in responses.

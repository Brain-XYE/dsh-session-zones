/**
 * Host half of the session-zones bundle.
 *
 * Owns one JSON state file under the DSH home and exposes a tiny same-origin
 * route used by the browser half. No session, workspace, or agent data is
 * touched. Every failure is contained to the route: startup never depends on
 * this file being readable.
 */

import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createNativeAttentionBridge } from './attention-native.js'
import { emptyState, LEGACY_STATE_VERSION, STATE_VERSION, validateState } from '../src/pure.mjs'

export const name = 'session-zones'
export const inject = ['connection']

const ROUTE = '/api/dsh-session-zones/state'
const ATTENTION_ROUTE = '/api/dsh-session-zones/attention'
const MAX_BODY_BYTES = 1024 * 1024
const MAX_BACKUPS = 12

let writeTail = Promise.resolve()

function exclusive(operation) {
  const run = writeTail.then(operation, operation)
  writeTail = run.then(() => undefined, () => undefined)
  return run
}

function stateDirectory() {
  const home = process.env.DSH_HOME || path.join(os.homedir(), '.dsh')
  return path.join(home, 'storages', 'dsh-session-zones')
}

function stateFile() {
  return path.join(stateDirectory(), 'state.json')
}

function backupsDirectory() {
  return path.join(stateDirectory(), 'backups')
}

function previousStateFile() {
  return path.join(stateDirectory(), 'state.prev.json')
}

async function pruneBackups() {
  try {
    const names = (await fs.readdir(backupsDirectory()))
      .filter(name => /^state-.*\.json$/.test(name))
      .sort()
      .reverse()
    for (const name of names.slice(MAX_BACKUPS)) {
      await fs.rm(path.join(backupsDirectory(), name), { force: true }).catch(() => {})
    }
  } catch {
    // No backup directory yet.
  }
}

/** Keep a timestamped copy of a state file without requiring user action. */
async function backupFile(file, tag) {
  try {
    const data = await fs.readFile(file)
    const directory = backupsDirectory()
    await fs.mkdir(directory, { recursive: true })
    await fs.writeFile(path.join(directory, `state-${Date.now()}-${tag}.json`), data)
    await pruneBackups()
  } catch (error) {
    if (!error || error.code !== 'ENOENT') {
      console.warn('[session-zones] cannot keep a timestamped state backup:', error)
    }
  }
}

/**
 * Pre-1.0 development builds stored the same state under this directory. It is
 * only ever read, never written or renamed, so an upgrade (or a downgrade)
 * leaves the old file untouched; the first save lands in the new directory.
 */
function legacyStateFile() {
  const home = process.env.DSH_HOME || path.join(os.homedir(), '.dsh')
  return path.join(home, 'storages', 'dsh-session-groups', 'state.json')
}

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
    },
  })
}

async function backupCorrupt(reason) {
  const source = stateFile()
  const target = path.join(stateDirectory(), `state.corrupt-${Date.now()}.json`)
  try {
    await fs.rename(source, target)
    console.warn(`[session-zones] state file is invalid (${reason}); moved to ${target}`)
  } catch {
    // A backup failure never blocks serving the panel; the next write replaces it.
  }
}

/**
 * Read one state file.
 * @returns the validated (possibly migrated) state plus whether it changed
 *   version, or `null` when the file is absent or unusable.
 */
async function readStateAt(file, backupInvalid) {
  let text
  try {
    text = await fs.readFile(file, 'utf8')
  } catch (error) {
    if (error && error.code === 'ENOENT') return null
    console.warn('[session-zones] cannot read state file:', error)
    return null
  }
  let parsed
  try {
    parsed = JSON.parse(text)
  } catch {
    if (backupInvalid) await backupCorrupt('invalid JSON')
    return null
  }
  const checked = validateState(parsed)
  if (!checked.ok) {
    if (backupInvalid) await backupCorrupt(checked.error)
    return null
  }
  const rawVersion = parsed.version === undefined ? LEGACY_STATE_VERSION : parsed.version
  return { state: checked.state, migrated: rawVersion !== STATE_VERSION }
}

/** Prefer the newest valid timestamped backup, then the one-slot rollback copy. */
async function restoreLatestBackup() {
  const candidates = []
  try {
    const names = (await fs.readdir(backupsDirectory()))
      .filter(name => /^state-.*\.json$/.test(name))
      .sort()
      .reverse()
    for (const name of names) candidates.push(path.join(backupsDirectory(), name))
  } catch {
    // No backup directory yet.
  }
  candidates.push(previousStateFile())
  for (const candidate of candidates) {
    const read = await readStateAt(candidate, false)
    if (read !== null) return read
  }
  return null
}

async function readState() {
  const current = await readStateAt(stateFile(), true)
  if (current !== null) {
    if (current.migrated) {
      try {
        // Persisting the migrated copy keeps every later read on the current
        // schema. writeState keeps the old v1 file in state.prev.json and in
        // backups/ before replacing it.
        await writeState(current.state, 'migration')
      } catch (error) {
        console.warn('[session-zones] cannot persist migrated state:', error)
      }
    }
    return current.state
  }
  const restored = await restoreLatestBackup()
  if (restored !== null) {
    try {
      await writeState(restored.state, 'restore')
    } catch (error) {
      console.warn('[session-zones] cannot restore the latest backup:', error)
    }
    return restored.state
  }
  // Read-only fallback for state written by the pre-1.0 development builds.
  const legacy = await readStateAt(legacyStateFile(), false)
  if (legacy !== null) {
    // The legacy file itself is never touched; its bytes go into backups/ and
    // the migrated state is written to the current directory.
    await backupFile(legacyStateFile(), 'legacy')
    try {
      await writeState(legacy.state, 'legacy-migration')
    } catch (error) {
      console.warn('[session-zones] cannot persist the legacy migration:', error)
    }
    return legacy.state
  }
  return emptyState()
}

async function writeState(state, tag = 'write') {
  const directory = stateDirectory()
  await fs.mkdir(directory, { recursive: true })
  await backupFile(stateFile(), tag)
  // Keep one rollback copy of the previous state before replacing it. A failed
  // copy (for example on the very first write) never blocks the save.
  try {
    await fs.copyFile(stateFile(), previousStateFile())
  } catch (error) {
    if (!error || error.code !== 'ENOENT') {
      console.warn('[session-zones] cannot keep the previous state copy:', error)
    }
  }
  const temporary = path.join(directory, `.state.${process.pid}.${Date.now()}.tmp`)
  await fs.writeFile(temporary, JSON.stringify(state), 'utf8')
  try {
    await fs.rename(temporary, stateFile())
  } catch (error) {
    try {
      await fs.rm(temporary, { force: true })
    } catch {
      // Best-effort cleanup only.
    }
    throw error
  }
}

async function handleRequest(request) {
  if (request.method === 'GET') {
    const state = await exclusive(readState)
    return jsonResponse(state)
  }

  if (request.method !== 'POST') {
    return new Response('method not allowed', { status: 405 })
  }

  const declaredLength = Number(request.headers.get('content-length') ?? '0')
  if (Number.isFinite(declaredLength) && declaredLength > MAX_BODY_BYTES) {
    return new Response('state is too large', { status: 413 })
  }
  let text
  try {
    text = await request.text()
  } catch {
    return new Response('invalid request body', { status: 400 })
  }
  if (Buffer.byteLength(text, 'utf8') > MAX_BODY_BYTES) {
    return new Response('state is too large', { status: 413 })
  }

  let body
  try {
    body = JSON.parse(text)
  } catch {
    return new Response('invalid JSON', { status: 400 })
  }
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    return new Response('invalid request', { status: 400 })
  }
  const baseRevision = body.baseRevision
  if (!Number.isInteger(baseRevision) || baseRevision < 0) {
    return new Response('invalid baseRevision', { status: 400 })
  }
  const checked = validateState(body.state)
  if (!checked.ok) {
    return new Response(checked.error, { status: 400 })
  }
  // An older client can send a valid older shape (without hidden folders or
  // per-workspace Loose order) and silently wipe fields it does not know. Make
  // it reload instead: Host owns schema migrations, clients only write current.
  if (body.state.version !== STATE_VERSION) {
    return new Response('state version is out of date; reload the window', { status: 400 })
  }

  return exclusive(async () => {
    const current = await readState()
    if (baseRevision !== current.revision) return jsonResponse(current, 409)
    const next = {
      ...checked.state,
      revision: current.revision + 1,
      updatedAt: Date.now(),
    }
    try {
      await writeState(next)
    } catch (error) {
      console.warn('[session-zones] cannot write state file:', error)
      return new Response('state write failed', { status: 500 })
    }
    return jsonResponse(next)
  })
}

/**
 * Register the state route once Connection is available.
 * @param {import('@deepseek-ai/cordis').Context} ctx
 */
export function apply(ctx) {
  const connection = ctx.connection ?? Reflect.get(ctx, 'connection')
  if (connection === undefined || typeof connection.fetch?.register !== 'function') {
    console.warn('[session-zones] connection service is unavailable; panel will run from local cache')
    return
  }
  try {
    ctx.effect(() => connection.fetch.register({
      path: ROUTE,
      methods: ['GET', 'POST'],
      requestBody: 'buffered',
      fetch: handleRequest,
    }), 'session-zones: state route')
  } catch (error) {
    console.warn('[session-zones] cannot register state route:', error)
  }
  const attention = createNativeAttentionBridge()
  try {
    ctx.effect(() => connection.fetch.register({
      path: ATTENTION_ROUTE,
      methods: ['GET', 'POST'],
      requestBody: 'buffered',
      fetch: request => attention.handleRequest(request),
    }), 'session-zones: attention route')
    ctx.effect(() => () => attention.dispose(), 'session-zones: native attention cleanup')
  } catch (error) {
    console.warn('[session-zones] cannot register attention route:', error)
  }
}

/**
 * Windows companion for the attention layer.
 *
 * The browser half sends a fully rendered notice description over the
 * authenticated same-origin Connection route. A short-lived PowerShell launcher
 * uses Start-Process to give each notice its own PowerShell/WPF lifetime, so it
 * keeps its visible window after Node and DSH exit. The window owns its
 * 10-second lifetime and writes one result file on timeout or button press;
 * the Client polls those results and applies any approval through its own live
 * PendingApproval.
 *
 * The child uses a private payload/result file pair, not command-line text and
 * not a network endpoint. Nothing here writes session, approval, or zone data.
 */

import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const WINDOW_WIDTH = 440
const WINDOW_HEIGHTS = { approval: 366, completion: 132 }
const WINDOW_GAP = 12
const WINDOW_BOTTOM_MARGIN = 18
const MAX_BODY_BYTES = 64 * 1024
const ATTENTION_MS = 10000
const ACTIONS = new Set(['allowed-once', 'rejected', 'view', 'details', 'dismiss', 'timeout'])
const SCRIPT_PATH = fileURLToPath(new URL('../assets/attention-window.ps1', import.meta.url))
const LAUNCHER_PATH = fileURLToPath(new URL('../assets/attention-launcher.ps1', import.meta.url))

function defaultPowerShell() {
  const root = process.env.SystemRoot || process.env.WINDIR || 'C:\\Windows'
  return path.join(root, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
}

function response(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  })
}

function text(value, max) {
  return typeof value === 'string' ? value.slice(0, max) : ''
}

function normalizeNotice(raw) {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('invalid notice')
  const kind = raw.kind === 'approval' ? 'approval' : raw.kind === 'completion' ? 'completion' : null
  if (kind === null) throw new Error('invalid notice kind')
  const id = typeof raw.id === 'string' ? raw.id.trim() : ''
  if (id === '' || id.length > 300) throw new Error('invalid notice id')
  const labels = raw.labels && typeof raw.labels === 'object' ? raw.labels : {}
  const notice = {
    id,
    kind,
    failed: kind === 'completion' && raw.failed === true,
    title: text(raw.title, 120),
    sessionTitle: text(raw.sessionTitle, 240) || text(raw.title, 240),
    badge: text(raw.badge, 4) || (kind === 'approval' ? '!' : 'OK'),
  }
  if (kind === 'approval') {
    notice.toolLabel = text(raw.toolLabel, 200)
    notice.reason = text(raw.reason, 1600)
    notice.command = text(raw.command, 1600)
    notice.labels = {
      details: text(labels.details, 80) || 'Details',
      reject: text(labels.reject, 80) || 'Reject',
      allow: text(labels.allow, 80) || 'Allow once',
    }
  } else {
    notice.countLabel = text(raw.countLabel, 200)
    notice.labels = { view: text(labels.view, 80) || 'View' }
  }
  return notice
}

/**
 * @param {object} deps Optional test seams (spawn, fs, paths, supported).
 */
export function createNativeAttentionBridge(deps = {}) {
  const platform = deps.platform ?? process.platform
  const scriptPath = deps.scriptPath ?? SCRIPT_PATH
  const launcherPath = deps.launcherPath ?? LAUNCHER_PATH
  const powershellPath = deps.powershellPath ?? defaultPowerShell()
  const spawnImpl = deps.spawn ?? spawn
  const fsImpl = deps.fs ?? fs
  const killImpl = deps.kill ?? (pid => { process.kill(pid); return true })
  const isAlive = deps.isAlive ?? (pid => { try { process.kill(pid, 0); return true } catch (error) { return error?.code === 'EPERM' } })
  const tempDir = deps.tempDir ?? path.join(os.tmpdir(), 'dsh-session-zones-attention', String(process.pid))
  const noticeMs = deps.noticeMs ?? ATTENTION_MS
  const supported = deps.supported ?? (platform === 'win32'
    && existsSync(scriptPath) && existsSync(launcherPath) && existsSync(powershellPath))
  const windows = new Map()
  const actions = []
  let sequence = 0
  let disposed = false

  function nextBottomOffset() {
    if (windows.size === 0) return WINDOW_BOTTOM_MARGIN
    let highest = 0
    for (const record of windows.values()) {
      highest = Math.max(highest, record.bottomOffset + record.height + WINDOW_GAP)
    }
    return highest
  }

  function forget(record) {
    if (windows.get(record.id) === record) windows.delete(record.id)
  }

  function dismissById(id) {
    const record = windows.get(id)
    if (record === undefined || record.finished) return
    record.dismissed = true
    record.finished = true
    forget(record)
    try { killImpl(record.pid) } catch { /* already gone */ }
    void removeFiles(record)
  }

  function dismissAll() {
    for (const id of [...windows.keys()]) dismissById(id)
  }

  async function removeFiles(record) {
    try { await fsImpl.rm(record.resultPath, { force: true }) } catch { /* ignore */ }
    try { await fsImpl.rm(record.pidPath, { force: true }) } catch { /* ignore */ }
    try { await fsImpl.rm(record.payloadPath, { force: true }) } catch { /* ignore */ }
  }

  /**
   * Collect windows that wrote a result or vanished. Called before every route
   * operation, so the Client's existing poll cadence also reaps native windows
   * that timed out or crashed between polls.
   */
  async function collectFinished() {
    for (const record of [...windows.values()]) {
      if (windows.get(record.id) !== record) continue
      let action = null
      let hasResult = false
      try {
        const text = await fsImpl.readFile(record.resultPath, 'utf8')
        hasResult = true
        try {
          const parsed = JSON.parse(text)
          if (parsed && parsed.id === record.id && typeof parsed.action === 'string' && ACTIONS.has(parsed.action)) {
            action = parsed.action
          }
        } catch { /* an incomplete write is retried on the next poll */ }
      } catch { /* no result yet */ }
      if (hasResult && action !== null) {
        record.finished = true
        forget(record)
        await removeFiles(record)
        actions.push({ id: record.id, action })
        continue
      }
      let alive = false
      try { alive = isAlive(record.pid) === true } catch { alive = false }
      if (!alive) {
        record.finished = true
        forget(record)
        await removeFiles(record)
        actions.push({ id: record.id, action: 'lost' })
      }
    }
  }

  async function showNotice(raw) {
    if (disposed) throw new Error('attention bridge is disposed')
    if (!supported) return { ok: false, native: false, error: 'unsupported' }
    const notice = normalizeNotice(raw)
    dismissById(notice.id)
    const height = WINDOW_HEIGHTS[notice.kind]
    const bottomOffset = nextBottomOffset()
    const payload = {
      ...notice,
      width: WINDOW_WIDTH,
      height,
      bottomOffset,
      timeoutMs: noticeMs,
    }
    await fsImpl.mkdir(tempDir, { recursive: true })
    sequence += 1
    const payloadPath = path.join(tempDir, `notice-${process.pid}-${Date.now()}-${sequence}.json`)
    const resultPath = payloadPath + '.result'
    const pidPath = payloadPath + '.pid'
    try {
      await fsImpl.writeFile(payloadPath, JSON.stringify(payload), 'utf8')
    } catch (error) {
      console.warn('[session-zones] cannot write native attention payload:', error)
      return { ok: false, native: false, error: 'io' }
    }
    let launcher
    try {
      launcher = spawnImpl(powershellPath, [
        '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden',
        '-File', launcherPath, '-WindowScript', scriptPath,
        '-PayloadPath', payloadPath, '-ResultPath', resultPath, '-PidPath', pidPath,
      ], { windowsHide: true, detached: false, stdio: 'ignore' })
    } catch (error) {
      console.warn('[session-zones] cannot start native attention window:', error)
      try { await fsImpl.rm(payloadPath, { force: true }) } catch { /* ignore */ }
      return { ok: false, native: false, error: 'spawn' }
    }
    const launched = await new Promise(resolve => {
      let settled = false
      const finish = value => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        resolve(value)
      }
      const timer = setTimeout(() => {
        try { launcher.kill() } catch { /* ignore */ }
        finish(false)
      }, deps.launchTimeoutMs ?? 5000)
      launcher.once('exit', code => finish(code === 0))
      launcher.once('error', () => finish(false))
    })
    let pid = 0
    if (launched) {
      try {
        const raw = (await fsImpl.readFile(pidPath, 'utf8')).trim()
        if (/^[0-9]+$/.test(raw)) pid = Number(raw)
      } catch { /* reported below */ }
    }
    if (pid === 0) {
      try { await fsImpl.rm(payloadPath, { force: true }) } catch { /* ignore */ }
      try { await fsImpl.rm(pidPath, { force: true }) } catch { /* ignore */ }
      try { await fsImpl.rm(resultPath, { force: true }) } catch { /* ignore */ }
      return { ok: false, native: false, error: 'spawn' }
    }
    const record = { id: notice.id, pid, height, bottomOffset, payloadPath, resultPath, pidPath, dismissed: false, finished: false }
    windows.set(notice.id, record)
    return { ok: true, native: true }
  }

  async function handleRequest(request) {
    if (request.method === 'GET') {
      return response({ ok: true, native: supported, actions: [] })
    }
    if (request.method !== 'POST') return response({ ok: false, native: supported, error: 'method' }, 405)
    const declaredLength = Number(request.headers.get('content-length') ?? '0')
    if (Number.isFinite(declaredLength) && declaredLength > MAX_BODY_BYTES) {
      return response({ ok: false, native: supported, error: 'too large' }, 413)
    }
    let raw
    try { raw = await request.json() } catch { return response({ ok: false, native: supported, error: 'invalid JSON' }, 400) }
    if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
      return response({ ok: false, native: supported, error: 'invalid request' }, 400)
    }
    try {
      await collectFinished()
      if (raw.op === 'poll') {
        return response({ ok: true, native: supported, actions: actions.splice(0) })
      }
      if (raw.op === 'show') {
        const shown = await showNotice(raw.notice)
        return response(shown)
      }
      if (raw.op === 'dismiss') {
        if (typeof raw.id === 'string') dismissById(raw.id)
        return response({ ok: true, native: supported })
      }
      if (raw.op === 'clear') {
        dismissAll()
        return response({ ok: true, native: supported })
      }
      return response({ ok: false, native: supported, error: 'unknown operation' }, 400)
    } catch (error) {
      console.warn('[session-zones] native attention bridge request failed:', error)
      return response({ ok: false, native: supported, error: 'internal' }, 500)
    }
  }

  function dispose() {
    // Deliberately do not kill windows here: on a normal Desktop exit the Host
    // may dispose plugins before the process ends, and a separate notice should
    // still run until its own 10-second timer. Explicit 'clear' is used only
    // when the user switches alerts off.
    disposed = true
    actions.length = 0
  }

  return {
    handleRequest,
    dispose,
    supported,
    activeCount: () => windows.size,
    // Test helpers; not called by production code.
    _show: showNotice,
    _actions: actions,
    _windows: windows,
  }
}

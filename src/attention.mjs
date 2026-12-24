/**
 * Completion and approval attention for the zones plugin.
 *
 * This half lives entirely in the Client. It reads the official Session status
 * table, never writes reading records, and forwards an approval decision only
 * through the PendingApproval object that the official approval UI already
 * exposes. A reminder is a local presentation: dismissing it never answers,
 * rejects or changes a permission request.
 */

const ATTENTION_PREF_KEY = 'dsh.session-zones.attention.v1'
const ATTENTION_NATIVE_ROUTE = '/api/dsh-session-zones/attention'
/** Every completion or approval notice disappears after ten seconds without a response. */
export const ATTENTION_DONE_MS = 10000
/**
 * The Host publishes the turn-end reading record and the running flag over
 * different channels. Pair the two within a short window; older idle states
 * must not turn a later manual "mark unread" into a new completion alert.
 */
export const ATTENTION_UNREAD_WINDOW_MS = 8000

function attentionEmptyStatus() {
  return { running: undefined, unread: false, failed: false, pendingInteraction: undefined }
}

function attentionNormalizeStatuses(raw) {
  const out = new Map()
  if (raw === null || raw === undefined || typeof raw.entries !== 'function') return out
  for (const [id, status] of raw) {
    if (typeof id !== 'string' || status === null || typeof status !== 'object') continue
    out.set(id, {
      running: typeof status.running === 'boolean' ? status.running : undefined,
      unread: status.completionUnread === true,
      failed: status.completionFailed === true,
      pendingInteraction: status.pendingInteraction ?? undefined,
    })
  }
  return out
}

function attentionIsApproval(request) {
  return request !== null
    && request !== undefined
    && typeof request === 'object'
    && request.kind === 'approval'
    && typeof request.answer === 'function'
    && request.key !== undefined
}

function attentionEntryId(sessionId, request) {
  return 'approval:' + sessionId + ':' + String(request.key)
}

function attentionReadEnabled() {
  try {
    const raw = JSON.parse(localStorage.getItem(ATTENTION_PREF_KEY) || 'null')
    return raw !== null && typeof raw === 'object' && raw.enabled === true
  } catch {
    return false
  }
}

function attentionWriteEnabled(enabled) {
  try {
    localStorage.setItem(ATTENTION_PREF_KEY, JSON.stringify({ enabled: enabled === true }))
  } catch {
    // A private profile or a full store only loses the preference; reminders
    // still work for this page lifetime.
  }
}

/**
 * Read a shell command that the official approval detail would show. This is
 * deliberately best-effort and presentation-only: the permission decision is
 * still made against the exact PendingApproval object, never against this text.
 */
function attentionCommandPreview(ctx, sessionId, request) {
  try {
    if (request.callId === undefined || typeof request.callId !== 'string') return ''
    const binding = ctx && ctx.sessions && typeof ctx.sessions.binding === 'function'
      ? ctx.sessions.binding(sessionId)
      : undefined
    const entries = binding && binding.eventSource
      ? binding.eventSource.getSnapshot().entries
      : null
    if (!Array.isArray(entries)) return ''
    for (let index = entries.length - 1; index >= 0; index -= 1) {
      const event = entries[index] && entries[index].event
      if (event === null || event === undefined || event.type !== 'tool/call') continue
      const data = event.data
      if (data === null || data === undefined || String(data.callId) !== String(request.callId)) continue
      if (data.name !== request.toolName) continue
      let args
      try { args = typeof data.arguments === 'string' ? JSON.parse(data.arguments) : data.arguments } catch { continue }
      if (args === null || typeof args !== 'object') continue
      const command = data.name === 'terminal_send' ? args.text : args.command
      if (typeof command !== 'string' || command.trim() === '') continue
      return command.length > 500 ? command.slice(0, 500) + '…' : command
    }
  } catch {
    // The notice remains useful with the official reason alone.
  }
  return ''
}

/**
 * Small Web Audio chime player. It synthesizes both cues, coalesces a burst of
 * simultaneous events into one cue, and never overlaps two playing cues.
 */
function createAttentionSound(deps = {}) {
  const host = typeof window !== 'undefined' ? window : globalThis
  const setTimer = deps.setTimeout ?? ((callback, ms) => setTimeout(callback, ms))
  const clearTimer = deps.clearTimeout ?? (id => clearTimeout(id))
  const now = deps.now ?? (() => Date.now())
  const gapMs = deps.gapMs ?? 540
  const sameCueWindowMs = deps.sameCueWindowMs ?? 1400
  let audio = null
  let disposed = false
  let attached = false
  let timer = 0
  let pending = null
  let lastAt = -Infinity
  let lastKind = ''

  function context() {
    if (disposed || audio !== null) return audio
    const Ctor = host && (host.AudioContext || host.webkitAudioContext)
    if (typeof Ctor !== 'function') return null
    try { audio = new Ctor() } catch { audio = null }
    return audio
  }

  function resume() {
    const current = context()
    if (current === null) return
    if (current.state === 'suspended' && typeof current.resume === 'function') {
      try {
        const result = current.resume()
        if (result && typeof result.catch === 'function') result.catch(() => {})
      } catch {
        // Browsers may refuse until the next gesture; armUnlock follows that.
      }
    }
  }

  function unlock() { resume() }

  function attachUnlock() {
    if (attached || disposed || typeof host.addEventListener !== 'function') return
    attached = true
    try {
      host.addEventListener('pointerdown', unlock, true)
      host.addEventListener('keydown', unlock, true)
    } catch {
      attached = false
    }
  }

  function detachUnlock() {
    if (!attached || typeof host.removeEventListener !== 'function') return
    attached = false
    try {
      host.removeEventListener('pointerdown', unlock, true)
      host.removeEventListener('keydown', unlock, true)
    } catch {
      // The page is going away.
    }
  }

  function tone(current, type, start, frequency, duration, peak) {
    const oscillator = current.createOscillator()
    const gain = current.createGain()
    oscillator.type = type
    oscillator.frequency.setValueAtTime(frequency, start)
    gain.gain.setValueAtTime(0.0001, start)
    gain.gain.exponentialRampToValueAtTime(peak, start + 0.018)
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration)
    oscillator.connect(gain)
    gain.connect(current.destination)
    oscillator.start(start)
    oscillator.stop(start + duration + 0.025)
  }

  function scheduleTones(current, kind) {
    if (disposed || current.state !== 'running') return
    try {
      const start = current.currentTime + 0.012
      if (kind === 'approval') {
        tone(current, 'triangle', start, 783.99, 0.13, 0.085)
        tone(current, 'triangle', start + 0.105, 987.77, 0.13, 0.085)
        tone(current, 'triangle', start + 0.21, 783.99, 0.18, 0.075)
      } else if (kind === 'failure') {
        tone(current, 'sine', start, 392.0, 0.2, 0.07)
        tone(current, 'sine', start + 0.16, 293.66, 0.3, 0.07)
      } else {
        tone(current, 'sine', start, 659.25, 0.22, 0.07)
        tone(current, 'sine', start + 0.13, 880.0, 0.3, 0.065)
      }
    } catch {
      // Sound is optional; the visual notice remains.
    }
  }

  function emit(kind) {
    const current = context()
    if (current === null) return
    // A brand-new AudioContext can still be blocked by autoplay policy. Do not
    // queue tones on its frozen clock: they would all start together after the
    // next click. Only schedule while the context is actually running.
    if (current.state === 'suspended' && typeof current.resume === 'function') {
      try {
        const resumed = current.resume()
        if (resumed && typeof resumed.then === 'function') {
          resumed.then(() => scheduleTones(current, kind)).catch(() => {})
        }
      } catch {
        // The unlock listener will try again on the next pointer or key.
      }
      return
    }
    scheduleTones(current, kind)
  }

  function priority(kind) {
    return kind === 'approval' ? 3 : kind === 'failure' ? 2 : 1
  }

  function flush() {
    if (timer) {
      try { clearTimer(timer) } catch { /* ignore */ }
      timer = 0
    }
    if (disposed || pending === null) return
    const kind = pending
    pending = null
    lastAt = now()
    lastKind = kind
    emit(kind)
  }

  function play(kind) {
    if (disposed || (kind !== 'completion' && kind !== 'failure' && kind !== 'approval')) return
    attachUnlock()
    const moment = now()
    if (kind === lastKind && moment - lastAt < sameCueWindowMs) return
    if (pending !== null) {
      if (priority(kind) > priority(pending)) pending = kind
      return
    }
    if (moment - lastAt >= gapMs) {
      lastAt = moment
      lastKind = kind
      emit(kind)
      return
    }
    pending = kind
    timer = setTimer(flush, Math.max(1, gapMs - Math.max(0, moment - lastAt)))
  }

  function stop() {
    if (timer) {
      try { clearTimer(timer) } catch { /* ignore */ }
      timer = 0
    }
    pending = null
    lastAt = -Infinity
    lastKind = ''
  }

  function dispose() {
    disposed = true
    stop()
    detachUnlock()
    try { audio?.close?.() } catch { /* ignore */ }
    audio = null
  }

  return { attachUnlock, detachUnlock, play, prime: resume, stop, dispose }
}

/**
 * Standard Notification wrapper. The desktop application's page uses Electron's
 * renderer Notification; an ordinary browser must have already granted it.
 */
function createAttentionNotifier(deps = {}) {
  const active = new Map()
  const getNotification = deps.getNotification ?? (() => typeof Notification === 'undefined' ? null : Notification)

  function close(id) {
    const notice = active.get(id)
    if (!notice) return
    active.delete(id)
    try { notice.close() } catch { /* ignore */ }
  }

  function closeAll() {
    for (const id of [...active.keys()]) close(id)
  }

  function notify(entry, title, body, onClick) {
    const NotificationCtor = getNotification()
    if (typeof NotificationCtor !== 'function' || NotificationCtor.permission !== 'granted') return false
    try {
      close(entry.id)
      const notice = new NotificationCtor(title, {
        body,
        tag: 'dsh-session-zones:' + entry.id,
        silent: true,
      })
      const cleanup = () => { if (active.get(entry.id) === notice) active.delete(entry.id) }
      notice.onclick = () => {
        cleanup()
        try { notice.close() } catch { /* ignore */ }
        try { onClick() } catch (error) { console.warn('[session-zones] notification click failed:', error) }
      }
      notice.onclose = cleanup
      notice.onerror = cleanup
      active.set(entry.id, notice)
      return true
    } catch (error) {
      console.warn('[session-zones] cannot show a system notification:', error)
      return false
    }
  }

  return { close, closeAll, notify }
}

/**
 * Same-origin bridge to the Host's detached Windows notices. This is only
 * called from the desktop browser half; a normal browser simply learns that
 * the native route is unavailable and keeps the in-app fallback.
 */
function createAttentionDesktopBridge() {
  async function post(body) {
    if (typeof fetch !== 'function') return null
    try {
      const response = await fetch(ATTENTION_NATIVE_ROUTE, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      })
      if (!response.ok) return null
      const value = await response.json()
      return value !== null && typeof value === 'object' ? value : null
    } catch {
      return null
    }
  }
  return {
    poll: () => post({ op: 'poll' }),
    show: notice => post({ op: 'show', notice }),
    dismiss: id => post({ op: 'dismiss', id }),
    clear: () => post({ op: 'clear' }),
  }
}

function attentionNotificationPermission() {
  if (typeof Notification === 'undefined') return 'unsupported'
  return typeof Notification.permission === 'string' ? Notification.permission : 'default'
}

function requestAttentionNotificationPermission() {
  if (typeof Notification === 'undefined') return Promise.resolve('unsupported')
  if (Notification.permission === 'granted') return Promise.resolve('granted')
  if (Notification.permission === 'denied') return Promise.resolve('denied')
  try {
    return new Promise(resolve => {
      let settled = false
      const finish = (value) => {
        if (settled) return
        settled = true
        resolve(typeof value === 'string' ? value : attentionNotificationPermission())
      }
      const result = Notification.requestPermission(finish)
      if (result && typeof result.then === 'function') result.then(finish, () => finish(attentionNotificationPermission()))
    })
  } catch {
    return Promise.resolve(attentionNotificationPermission())
  }
}

function attentionForeground() {
  if (typeof document === 'undefined' || typeof window === 'undefined') return false
  try {
    return document.visibilityState === 'visible' && typeof document.hasFocus === 'function' && document.hasFocus()
  } catch {
    return false
  }
}

/**
 * Observation and state for the attention layer.
 * @param ctx - Client plugin context (only read services are used).
 * @param deps - Optional test seams for the status source, clock, sound and notification adapters.
 */
export function createAttentionController(ctx, deps = {}) {
  const service = deps.service ?? (ctx && ctx.uiSession && ctx.uiSession.sessionStatus)
  const uiWorkspace = deps.uiWorkspace ?? (ctx && ctx.uiWorkspace)
  const sound = deps.sound ?? createAttentionSound(deps.soundDeps)
  const notifier = deps.notifier ?? createAttentionNotifier()
  const native = deps.native ?? null
  const text = deps.text ?? (key => key)
  const now = deps.now ?? (() => Date.now())
  const setTimer = deps.setTimeout ?? ((callback, ms) => setTimeout(callback, ms))
  const clearTimer = deps.clearTimeout ?? (id => clearTimeout(id))
  const setIntervalFn = deps.setInterval ?? ((callback, ms) => setInterval(callback, ms))
  const clearIntervalFn = deps.clearInterval ?? (id => clearInterval(id))
  const isForeground = deps.isForeground ?? attentionForeground
  const completionMs = deps.completionMs ?? ATTENTION_DONE_MS
  const unreadWindowMs = deps.unreadWindowMs ?? ATTENTION_UNREAD_WINDOW_MS
  const listeners = new Set()
  const timers = new Map()
  const markers = new Map()
  // Request objects are retained until their own `answerable` getter flips:
  // a higher-priority pending interaction can temporarily hide an approval
  // from the SessionStatus projection without settling it.
  const ignoredApprovals = new Map()
  const knownApprovals = new Map()
  const completionCounts = new Map()
  let enabled = deps.enabled === undefined ? attentionReadEnabled() : deps.enabled === true
  let snapshot = { enabled, entries: [], revealSeq: 0, pendingReveal: [], nativeSupported: native !== null ? null : false }
  let previous = new Map()
  let statusMap = new Map()
  let baseline = false
  let started = false
  let disposed = false
  let unsubscribe = null
  let nativePollTimer = null
  let nativePollBusy = false
  let nextSeq = 0

  function copy(key, params) {
    try {
      const value = text(key, params)
      return value === undefined || value === null ? key : String(value)
    } catch {
      return key
    }
  }

  function publish(patch) {
    snapshot = { ...snapshot, ...patch }
    for (const listener of [...listeners]) {
      try { listener() } catch (error) { console.warn('[session-zones] attention listener failed:', error) }
    }
  }

  function getTitle(sessionId) {
    try {
      const list = ctx && ctx.sessions && ctx.sessions.list
      const row = list && typeof list.getSnapshot === 'function'
        ? list.getSnapshot().byId[sessionId]
        : undefined
      const title = row && (row.displayTitle || row.title)
      if (typeof title === 'string' && title.trim() !== '') return title
    } catch {
      // Fall through to the stable fallback.
    }
    return copy('attention.untitled')
  }

  function openSession(sessionId) {
    try {
      if (uiWorkspace && typeof uiWorkspace.openSession === 'function') uiWorkspace.openSession(sessionId)
    } catch (error) {
      console.warn('[session-zones] cannot open the notified Session:', error)
    }
  }

  function clearCompletionTimer(id) {
    const timer = timers.get(id)
    if (timer === undefined) return
    timers.delete(id)
    try { clearTimer(timer) } catch { /* ignore */ }
  }

  function clearAllTimers() {
    for (const id of [...timers.keys()]) clearCompletionTimer(id)
  }

  function scheduleCompletionTimer(id) {
    clearCompletionTimer(id)
    const timer = setTimer(() => {
      timers.delete(id)
      if (disposed) return
      const current = snapshot.entries.find(entry => entry.id === id)
      if (current === undefined) return
      // The same ten-second expiry covers completion and approval notices. It
      // only hides this reminder: it never answers or rejects the request.
      dismiss(id)
    }, completionMs)
    timers.set(id, timer)
  }

  function completionEntry(entries, sessionId, status, at) {
    const id = 'completion:' + sessionId
    const existing = entries.find(entry => entry.id === id)
    const previousCount = completionCounts.get(sessionId)
      ?? (existing && existing.kind === 'completion' ? existing.count : 0)
    const count = previousCount + 1
    completionCounts.set(sessionId, count)
    const entry = {
      id,
      kind: 'completion',
      sessionId,
      failed: status.failed === true,
      count,
      at,
      seq: ++nextSeq,
    }
    return { entries: [entry, ...entries.filter(candidate => candidate.id !== id)], entry }
  }

  /**
   * Reconcile approval cards with the official pending-interaction snapshot.
   * Entries are keyed by Session + request key and hold the exact request
   * object, so two pending Sessions can never answer each other's request.
   */
  function syncApprovals(entries, next) {
    for (const store of [ignoredApprovals, knownApprovals]) {
      for (const [id, request] of [...store]) {
        if (request === null || request === undefined || request.answerable === false) store.delete(id)
      }
    }
    const active = new Map()
    for (const [sessionId, status] of next) {
      const request = status.pendingInteraction
      if (!attentionIsApproval(request)) continue
      if (request.answerable === false) continue
      active.set(sessionId, request)
    }
    const kept = []
    const removed = []
    for (const entry of entries) {
      if (entry.kind !== 'approval') {
        kept.push(entry)
        continue
      }
      const live = active.get(entry.sessionId)
      if (live === entry.request && attentionEntryId(entry.sessionId, live) === entry.id) kept.push(entry)
      else removed.push(entry.id)
    }
    const present = new Set(kept.map(entry => entry.id))
    const added = []
    const displayed = []
    for (const [sessionId, request] of active) {
      const id = attentionEntryId(sessionId, request)
      if (present.has(id) || ignoredApprovals.has(id)) continue
      const entry = {
        id,
        kind: 'approval',
        sessionId,
        request,
        requestKey: String(request.key),
        toolName: typeof request.toolName === 'string' ? request.toolName : '',
        reason: typeof request.reason === 'string' ? request.reason : '',
        displayReason: request.displayReason,
        callId: typeof request.callId === 'string' ? request.callId : undefined,
        command: attentionCommandPreview(ctx, sessionId, request),
        at: now(),
        seq: ++nextSeq,
        busy: false,
        error: null,
      }
      kept.unshift(entry)
      present.add(id)
      displayed.push(entry)
      if (knownApprovals.get(id) !== request) {
        knownApprovals.set(id, request)
        added.push(entry)
      }
    }
    return { entries: kept, added, displayed, removed }
  }

  function maybeNotify(entry) {
    if (!enabled || disposed) return
    // The native topmost window is the reminder on Desktop. The browser
    // notification is only a fallback for a non-native environment.
    if (snapshot.nativeSupported !== false) return
    let foreground = false
    try { foreground = isForeground() === true } catch { foreground = false }
    if (foreground) return
    const title = entry.kind === 'approval'
      ? copy('attention.notifyApproval')
      : entry.failed ? copy('attention.notifyFailed') : copy('attention.notifyDone')
    let body = getTitle(entry.sessionId)
    if (entry.kind === 'approval' && entry.toolName !== '') body += ' · ' + entry.toolName
    try {
      notifier.notify(entry, title, body, () => openSession(entry.sessionId))
    } catch (error) {
      console.warn('[session-zones] attention notification failed:', error)
    }
  }

  function finishRemovedApprovals(ids) {
    for (const id of ids) {
      clearCompletionTimer(id)
      try { notifier.close(id) } catch { /* ignore */ }
    }
  }

  function closeNative(id) {
    if (!native || snapshot.nativeSupported !== true) return
    try {
      const pending = native.dismiss(id)
      if (pending && typeof pending.catch === 'function') pending.catch(() => {})
    } catch { /* the fallback view is still useful */ }
  }

  function nativeNotice(entry) {
    const sessionTitle = getTitle(entry.sessionId)
    if (entry.kind === 'approval') {
      return {
        id: entry.id,
        kind: 'approval',
        sessionTitle,
        badge: '!',
        title: copy('attention.approval'),
        toolLabel: entry.toolName ? copy('attention.tool', { name: entry.toolName }) : copy('attention.toolUnknown'),
        reason: attentionReason(entry, ctx, (key, params) => copy(key, params)),
        command: entry.command || '',
        labels: {
          details: copy('attention.details'),
          reject: copy('attention.reject'),
          allow: copy('attention.allowOnce'),
        },
      }
    }
    return {
      id: entry.id,
      kind: 'completion',
      sessionTitle,
      badge: entry.failed ? '!' : 'OK',
      failed: entry.failed === true,
      title: copy(entry.failed ? 'attention.failed' : 'attention.done'),
      countLabel: entry.count > 1 ? copy('attention.repeat', { n: entry.count }) : '',
      labels: { view: copy('attention.view') },
    }
  }

  function presentNative(entry) {
    if (!native || disposed || snapshot.nativeSupported !== true) return
    let pending
    try { pending = native.show(nativeNotice(entry)) } catch { pending = null }
    Promise.resolve(pending).then(result => {
      if (disposed) return
      if (result && result.native === true) {
        if (snapshot.nativeSupported !== true) setNativeSupported(true)
      } else {
        setNativeSupported(false)
      }
    }).catch(() => { if (!disposed) setNativeSupported(false) })
  }

  function setNativeSupported(value) {
    const next = value === true
    if (snapshot.nativeSupported === next) return
    publish({ nativeSupported: next })
    if (next) {
      scheduleNativePoll()
      for (const entry of snapshot.entries) presentNative(entry)
    } else if (nativePollTimer !== null) {
      try { clearIntervalFn(nativePollTimer) } catch { /* ignore */ }
      nativePollTimer = null
    }
  }

  function scheduleNativePoll() {
    if (disposed || !native || nativePollTimer !== null || snapshot.nativeSupported !== true) return
    nativePollTimer = setIntervalFn(() => {
      if (!disposed && snapshot.entries.length > 0) void pollNative()
    }, 250)
  }

  async function pollNative() {
    if (disposed || !native || nativePollBusy) return
    nativePollBusy = true
    let result = null
    try { result = await native.poll() } catch { result = null }
    nativePollBusy = false
    if (disposed) return
    if (result && result.native === true) {
      if (snapshot.nativeSupported !== true) setNativeSupported(true)
      if (Array.isArray(result.actions)) {
        for (const action of result.actions) handleNativeAction(action)
      }
    } else if (snapshot.nativeSupported !== false) {
      setNativeSupported(false)
    }
  }

  function handleNativeAction(item) {
    if (!item || typeof item.id !== 'string' || typeof item.action !== 'string') return
    const entry = snapshot.entries.find(candidate => candidate.id === item.id)
    if (entry === undefined) return
    if (item.action === 'allowed-once' || item.action === 'rejected') {
      void answerApproval(item.id, item.action)
      return
    }
    if (item.action === 'view' || item.action === 'details') {
      dismiss(item.id)
      openSession(entry.sessionId)
      return
    }
    if (item.action === 'dismiss' || item.action === 'timeout' || item.action === 'lost') {
      dismiss(item.id)
    }
  }

  function observe(raw) {
    if (disposed) return
    const next = attentionNormalizeStatuses(raw)
    if (!baseline) {
      baseline = true
      previous = next
      statusMap = next
      let entries = snapshot.entries
      let removed = []
      let displayed = []
      if (enabled) {
        const synced = syncApprovals(entries, next)
        entries = synced.entries
        removed = synced.removed
        displayed = synced.displayed
        try { sound.attachUnlock?.() } catch { /* ignore */ }
      } else {
        entries = []
      }
      publish({ enabled, entries })
      finishRemovedApprovals(removed)
      for (const entry of displayed) {
        scheduleCompletionTimer(entry.id)
        presentNative(entry)
      }
      return
    }

    const prev = previous
    const at = now()
    let entries = snapshot.entries
    const addedDone = []
    const addedApprovals = []
    const displayedApprovals = []
    const removedApprovals = []
    const removedDone = []
    const pendingReveal = snapshot.pendingReveal.slice()
    let revealSeq = snapshot.revealSeq

    if (enabled) {
      for (const [sessionId, current] of next) {
        const old = prev.get(sessionId) ?? attentionEmptyStatus()
        const becameIdle = old.running === true && current.running === false
        const unreadArrived = old.unread === false && current.unread === true
        let completed = false
        if (becameIdle) {
          markers.delete(sessionId)
          if (!current.pendingInteraction) {
            if (current.unread) completed = true
            else markers.set(sessionId, at)
          }
        } else if (unreadArrived) {
          const since = markers.get(sessionId)
          markers.delete(sessionId)
          if (since !== undefined && at - since <= unreadWindowMs
            && !current.pendingInteraction && current.running !== true) completed = true
        } else if (current.running === true || (old.unread === true && current.unread === false)) {
          markers.delete(sessionId)
        }
        if (current.pendingInteraction) markers.delete(sessionId)
        if (!completed) continue
        const result = completionEntry(entries, sessionId, current, at)
        entries = result.entries
        addedDone.push(result.entry)
      }
      for (const [sessionId, since] of [...markers]) {
        if (at - since > unreadWindowMs) markers.delete(sessionId)
      }
      const synced = syncApprovals(entries, next)
      entries = synced.entries
      addedApprovals.push(...synced.added)
      displayedApprovals.push(...synced.displayed)
      removedApprovals.push(...synced.removed)
      entries = entries.filter(entry => {
        if (entry.kind !== 'completion') return true
        if (next.get(entry.sessionId)?.unread === true) return true
        removedDone.push(entry.id)
        return false
      })
      for (const sessionId of [...completionCounts.keys()]) {
        if (next.get(sessionId)?.unread !== true) completionCounts.delete(sessionId)
      }
      if (addedDone.length > 0) {
        for (const entry of addedDone) {
          if (!pendingReveal.includes(entry.sessionId)) pendingReveal.push(entry.sessionId)
        }
        revealSeq += 1
      }
    } else {
      entries = []
    }

    previous = next
    statusMap = next
    publish({ enabled, entries, pendingReveal, revealSeq })

    for (const id of [...removedDone, ...removedApprovals]) {
      clearCompletionTimer(id)
      try { notifier.close(id) } catch { /* ignore */ }
      closeNative(id)
    }
    for (const entry of addedDone) scheduleCompletionTimer(entry.id)
    for (const entry of displayedApprovals) scheduleCompletionTimer(entry.id)
    for (const entry of addedDone) presentNative(entry)
    for (const entry of displayedApprovals) presentNative(entry)
    for (const entry of addedApprovals) maybeNotify(entry)
    for (const entry of addedDone) maybeNotify(entry)
    if (addedDone.length > 0 || addedApprovals.length > 0) {
      const cue = addedApprovals.length > 0
        ? 'approval'
        : addedDone.some(entry => entry.failed) ? 'failure' : 'completion'
      try { sound.play?.(cue) } catch { /* ignore */ }
    }
  }

  function onChange() {
    if (disposed) return
    observe(service.getSnapshot())
  }

  function start() {
    if (started) return () => dispose()
    started = true
    if (service && typeof service.subscribe === 'function') {
      const off = service.subscribe(onChange)
      unsubscribe = typeof off === 'function' ? off : null
    }
    if (service && typeof service.getSnapshot === 'function') observe(service.getSnapshot())
    if (native) void pollNative()
    return () => dispose()
  }

  function dispose() {
    if (disposed) return
    disposed = true
    try { if (typeof unsubscribe === 'function') unsubscribe() } catch { /* ignore */ }
    unsubscribe = null
    if (nativePollTimer !== null) {
      try { clearIntervalFn(nativePollTimer) } catch { /* ignore */ }
      nativePollTimer = null
    }
    clearAllTimers()
    markers.clear()
    ignoredApprovals.clear()
    knownApprovals.clear()
    completionCounts.clear()
    listeners.clear()
    try { notifier.closeAll() } catch { /* ignore */ }
    try { sound.dispose?.() } catch { /* ignore */ }
  }

  function setEnabled(value) {
    const next = value === true
    if (disposed || next === enabled) return false
    enabled = next
    attentionWriteEnabled(next)
    markers.clear()
    ignoredApprovals.clear()
    knownApprovals.clear()
    completionCounts.clear()
    if (!next) {
      clearAllTimers()
      publish({ enabled: false, entries: [], pendingReveal: [] })
      if (native) {
        try {
          const pending = native.clear()
          if (pending && typeof pending.catch === 'function') pending.catch(() => {})
        } catch { /* ignore */ }
      }
      try { notifier.closeAll() } catch { /* ignore */ }
      try { sound.stop?.() } catch { /* ignore */ }
      return true
    }
    let entries = snapshot.entries
    let removed = []
    let displayed = []
    if (baseline) {
      // Show a currently waiting approval at once, but do not replay old
      // completions or make a sound for a request that predates enabling.
      const synced = syncApprovals(entries, statusMap)
      entries = synced.entries
      removed = synced.removed
      displayed = synced.displayed
    }
    publish({ enabled: true, entries })
    finishRemovedApprovals(removed)
    for (const entry of displayed) {
      scheduleCompletionTimer(entry.id)
      presentNative(entry)
    }
    try { sound.attachUnlock?.() } catch { /* ignore */ }
    try { sound.prime?.() } catch { /* ignore */ }
    return true
  }

  function dismiss(id) {
    if (disposed) return
    const entry = snapshot.entries.find(candidate => candidate.id === id)
    if (entry === undefined) return
    clearCompletionTimer(id)
    if (entry.kind === 'approval') ignoredApprovals.set(id, entry.request)
    publish({ entries: snapshot.entries.filter(candidate => candidate.id !== id) })
    try { notifier.close(id) } catch { /* ignore */ }
    closeNative(id)
  }

  function patchEntry(id, patch) {
    const index = snapshot.entries.findIndex(entry => entry.id === id)
    if (index < 0) return
    const entries = snapshot.entries.slice()
    entries[index] = { ...entries[index], ...patch }
    publish({ entries })
  }

  function removeEntry(id) {
    if (!snapshot.entries.some(entry => entry.id === id)) return
    clearCompletionTimer(id)
    publish({ entries: snapshot.entries.filter(entry => entry.id !== id) })
    closeNative(id)
  }

  /**
   * Answer exactly one live approval. The official object validates its own
   * one-shot lifetime; this guard prevents a visible old card from touching a
   * replacement request when the snapshot has already moved on.
   */
  async function answerApproval(id, decision) {
    if (disposed || !enabled) return false
    if (decision !== 'allowed-once' && decision !== 'rejected') return false
    const entry = snapshot.entries.find(candidate => candidate.id === id)
    if (entry === undefined || entry.kind !== 'approval' || entry.busy) return false
    const live = statusMap.get(entry.sessionId)?.pendingInteraction
    if (!attentionIsApproval(live) || live !== entry.request || String(live.key) !== entry.requestKey
      || live.answerable === false) {
      patchEntry(id, { error: 'attention.answerFailed' })
      return false
    }
    patchEntry(id, { busy: true, error: null })
    let ok = false
    try {
      await live.answer(decision)
      ok = true
    } catch (error) {
      console.warn('[session-zones] approval decision was not accepted:', error)
    }
    if (disposed) return ok
    if (ok) {
      const present = snapshot.entries.some(candidate => candidate.id === id)
      // Remember the answered id until the official pending set drops it;
      // otherwise an intermediate status snapshot could recreate the card.
      if (present) {
        ignoredApprovals.set(id, live)
        removeEntry(id)
      }
      try { notifier.close(id) } catch { /* ignore */ }
      return true
    }
    const current = snapshot.entries.find(candidate => candidate.id === id)
    if (current === undefined) return false
    const latest = statusMap.get(entry.sessionId)?.pendingInteraction
    if (!attentionIsApproval(latest) || latest !== entry.request || latest.answerable === false) {
      ignoredApprovals.set(id, entry.request)
      removeEntry(id)
      try { notifier.close(id) } catch { /* ignore */ }
    } else {
      patchEntry(id, { busy: false, error: 'attention.answerFailed' })
    }
    return false
  }

  /**
   * Consume only the reveal requests the sidebar is ready to resolve. A
   * session whose workspace membership has not arrived yet stays queued; the
   * next browser effect run (or the next completion) offers it again.
   */
  function takeRevealSessions(canReveal) {
    if (snapshot.pendingReveal.length === 0) return []
    const accepted = []
    const remaining = []
    for (const id of snapshot.pendingReveal) {
      if (statusMap.get(id)?.unread !== true) continue
      let ready = true
      if (typeof canReveal === 'function') {
        try { ready = canReveal(id) !== false } catch { ready = true }
      }
      if (ready) accepted.push(id)
      else remaining.push(id)
    }
    if (accepted.length > 0 || remaining.length !== snapshot.pendingReveal.length) {
      publish({ pendingReveal: remaining })
    }
    return accepted
  }

  function getSnapshot() { return snapshot }

  function subscribe(listener) {
    listeners.add(listener)
    return () => { listeners.delete(listener) }
  }

  return {
    answerApproval,
    dismiss,
    dispose,
    getSnapshot,
    requestNotifications: requestAttentionNotificationPermission,
    setEnabled,
    subscribe,
    start,
    takeRevealSessions,
  }
}

function attentionTime(at) {
  try {
    return new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  } catch {
    return ''
  }
}

function attentionTitleOf(ctx, sessionId, tt) {
  try {
    const row = ctx.sessions.list.getSnapshot().byId[sessionId]
    const title = row && (row.displayTitle || row.title)
    if (typeof title === 'string' && title.trim() !== '') return title
  } catch {
    // Fall through to the neutral label.
  }
  return tt('attention.untitled')
}

function attentionReason(entry, ctx, tt) {
  if (entry.displayReason && typeof entry.displayReason === 'object') {
    try {
      const resolved = ctx.locale && typeof ctx.locale.resolveText === 'function'
        ? ctx.locale.resolveText(entry.displayReason)
        : undefined
      if (typeof resolved === 'string' && resolved !== '') return resolved
    } catch {
      // The raw fallback below is still readable.
    }
    const raw = entry.displayReason.zh || entry.displayReason.en
    if (typeof raw === 'string' && raw !== '') return raw
  }
  if (typeof entry.reason === 'string' && entry.reason !== '') return entry.reason
  return tt('attention.approvalReasonUnknown')
}

function IconAttentionWarning({ size }) {
  return svg([
    'M12 3 2.8 19a1 1 0 0 0 .9 1.5h16.6a1 1 0 0 0 .9-1.5Z',
    'M12 9v4.5',
    'M12 17h.01',
  ], size || 16, 'dsz-attn-icon')
}

function IconAttentionDone({ size }) {
  return svg([
    'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z',
    'm8 12 2.6 2.6L16 9',
  ], size || 16, 'dsz-attn-icon')
}

function AttentionCloseButton({ label, onClick }) {
  return h('button', {
    type: 'button',
    className: 'dsz-attn-close',
    title: label,
    'aria-label': label,
    onClick,
  }, h(IconClose, { size: 13 }))
}

function AttentionCompletionCard({ entry, ctx, attention, tt }) {
  const title = attentionTitleOf(ctx, entry.sessionId, tt)
  return h('div', {
    className: 'dsz-attn-card' + (entry.failed ? ' is-failed' : ''),
    role: 'status',
    'aria-live': 'polite',
    'data-dsz-attention': entry.id,
  },
    h('div', { className: 'dsz-attn-head' },
      h('span', { className: 'dsz-attn-lead' + (entry.failed ? ' is-failed' : '') },
        h(IconAttentionDone, { size: 16 })),
      h('div', { className: 'dsz-attn-heading' },
        h('div', { className: 'dsz-attn-title' }, tt(entry.failed ? 'attention.failed' : 'attention.done')),
        h('div', { className: 'dsz-attn-session' }, title)),
      h('span', { className: 'dsz-attn-time' }, attentionTime(entry.at)),
      h(AttentionCloseButton, {
        label: tt('action.close'),
        onClick: () => attention.dismiss(entry.id),
      }),
    ),
    entry.count > 1
      ? h('div', { className: 'dsz-attn-meta' }, tt('attention.repeat', { n: entry.count }))
      : null,
    h('div', { className: 'dsz-attn-actions' },
      h('button', {
        type: 'button',
        className: 'dsz-attn-btn is-primary',
        onClick: () => {
          attention.dismiss(entry.id)
          ctx.uiWorkspace.openSession(entry.sessionId)
        },
      }, tt('attention.view')),
    ),
  )
}

function AttentionApprovalCard({ entry, ctx, attention, tt }) {
  const title = attentionTitleOf(ctx, entry.sessionId, tt)
  const reason = attentionReason(entry, ctx, tt)
  const answer = decision => { void attention.answerApproval(entry.id, decision) }
  const busy = entry.busy === true
  return h('div', {
    className: 'dsz-attn-card is-approval',
    role: 'alertdialog',
    'aria-modal': 'false',
    'aria-label': tt('attention.approval'),
    'aria-live': 'assertive',
    'data-dsz-attention': entry.id,
  },
    h('div', { className: 'dsz-attn-head' },
      h('span', { className: 'dsz-attn-lead is-warning' }, h(IconAttentionWarning, { size: 16 })),
      h('div', { className: 'dsz-attn-heading' },
        h('div', { className: 'dsz-attn-title' }, tt('attention.approval')),
        h('div', { className: 'dsz-attn-session' }, title)),
      h('span', { className: 'dsz-attn-time' }, attentionTime(entry.at)),
      h(AttentionCloseButton, {
        label: tt('attention.later'),
        onClick: () => attention.dismiss(entry.id),
      }),
    ),
    h('div', { className: 'dsz-attn-meta' },
      entry.toolName ? tt('attention.tool', { name: entry.toolName }) : tt('attention.toolUnknown')),
    h('div', { className: 'dsz-attn-reason' }, reason),
    entry.command ? h('pre', {
      className: 'dsz-attn-command',
      title: tt('attention.command'),
      'aria-label': tt('attention.command'),
    }, entry.command) : null,
    entry.error ? h('div', { className: 'dsz-attn-error', role: 'status' }, tt(entry.error)) : null,
    h('div', { className: 'dsz-attn-actions' },
      h('button', {
        type: 'button',
        className: 'dsz-attn-btn',
        disabled: busy,
        onClick: () => ctx.uiWorkspace.openSession(entry.sessionId),
      }, tt('attention.details')),
      h('button', {
        type: 'button',
        className: 'dsz-attn-btn is-danger',
        disabled: busy,
        onClick: () => answer('rejected'),
      }, tt('attention.reject')),
      h('button', {
        type: 'button',
        className: 'dsz-attn-btn is-allow',
        disabled: busy,
        onClick: () => answer('allowed-once'),
      }, busy ? tt('attention.answering') : tt('attention.allowOnce')),
    ),
  )
}

/**
 * Root-level `shell.overlay` occupant. It renders from the controller snapshot
 * and always keeps every active entry; it never replaces an earlier notice.
 */
export function createAttentionOverlay(ctx, attention) {
  return function SessionZonesAttentionOverlay({ t }) {
    const tt = useMemo(() => translator(t), [t])
    const state = useSyncExternalStore(attention.subscribe, attention.getSnapshot)
    if (!state.enabled || state.entries.length === 0) return null
    // On Desktop the native topmost window is the only visible reminder.
    // The root overlay is only for environments where that bridge is absent.
    if (state.nativeSupported !== false) return null
    return h('div', {
      className: 'dsz-attn-stack',
      'data-dsz-attention-stack': '',
      'aria-label': tt('attention.stack'),
    }, state.entries.map(entry => entry.kind === 'approval'
      ? h(AttentionApprovalCard, { key: entry.id, entry, ctx, attention, tt })
      : h(AttentionCompletionCard, { key: entry.id, entry, ctx, attention, tt })))
  }
}

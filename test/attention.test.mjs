import test from 'node:test'
import assert from 'node:assert/strict'
import { createAttentionController } from '../src/attention.mjs'

function fakeClock() {
  let moment = 1_000_000
  let nextTimer = 1
  const timers = new Map()
  return {
    now: () => moment,
    setTimeout(callback, ms) {
      const id = nextTimer++
      timers.set(id, { at: moment + ms, callback })
      return id
    },
    clearTimeout(id) { timers.delete(id) },
    advance(ms) {
      const end = moment + ms
      while (true) {
        let selected = null
        for (const [id, timer] of timers) {
          if (timer.at > end) continue
          if (selected === null || timer.at < selected.timer.at) selected = { id, timer }
        }
        if (selected === null) break
        timers.delete(selected.id)
        moment = selected.timer.at
        selected.timer.callback()
      }
      moment = end
    },
    pending: () => timers.size,
  }
}

function fakeService(initial = {}) {
  const normalize = value => ({
    running: value.running,
    completionUnread: value.completionUnread === true,
    completionFailed: value.completionFailed === true,
    pendingInteraction: value.pendingInteraction,
  })
  let snapshot = new Map(Object.entries(initial).map(([id, value]) => [id, normalize(value)]))
  const listeners = new Set()
  return {
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    update(values) {
      snapshot = new Map(Object.entries(values).map(([id, value]) => [id, normalize(value)]))
      for (const listener of [...listeners]) listener()
    },
  }
}

function fakeRequest(key, options = {}) {
  const request = {
    kind: 'approval',
    key,
    toolName: options.toolName ?? 'pwsh',
    reason: options.reason ?? 'run a command',
    displayReason: options.displayReason,
    callId: options.callId,
    answerable: true,
    calls: [],
    async answer(decision) {
      request.calls.push(decision)
      if (options.fail) throw new Error('the Host rejected the decision')
      request.answerable = false
    },
  }
  return request
}

function fakeNative(available = true) {
  let supported = available
  const actions = []
  const calls = { shows: [], dismisses: [], clears: 0, polls: 0 }
  return {
    bridge: {
      async poll() {
        calls.polls += 1
        return { ok: true, native: supported, actions: actions.splice(0) }
      },
      async show(notice) {
        calls.shows.push(notice)
        return { ok: supported, native: supported }
      },
      async dismiss(id) {
        calls.dismisses.push(id)
        return { ok: true, native: supported }
      },
      async clear() {
        calls.clears += 1
        return { ok: true, native: supported }
      },
    },
    calls,
    queue(item) { actions.push(item) },
    setAvailable(value) { supported = value },
  }
}

function harness(initial = {}, options = {}) {
  const clock = fakeClock()
  const service = fakeService(initial)
  const plays = []
  const sound = {
    play(kind) { plays.push(kind) },
    prime() {},
    attachUnlock() {},
    stop() {},
    dispose() {},
  }
  const notifications = []
  const closed = []
  const notifier = {
    notify(entry, title, body, onClick) { notifications.push({ entry, title, body, onClick }) },
    close(id) { closed.push(id) },
    closeAll() { closed.push('*') },
  }
  const opened = []
  const native = options.native ?? null
  const intervals = new Map()
  let nextInterval = 1
  const titles = options.titles ?? {}
  const ctx = {
    sessions: {
      list: {
        getSnapshot: () => ({
          byId: Object.fromEntries(Object.entries(titles).map(([id, title]) => [id, { displayTitle: title }])),
        }),
      },
    },
    uiWorkspace: { openSession(id) { opened.push(id) } },
  }
  const controller = createAttentionController(ctx, {
    service,
    enabled: options.enabled !== false,
    sound,
    notifier,
    native: native ? native.bridge : undefined,
    text: key => key,
    now: clock.now,
    setTimeout: clock.setTimeout,
    clearTimeout: clock.clearTimeout,
    setInterval(callback) {
      const id = nextInterval++
      intervals.set(id, callback)
      return id
    },
    clearInterval(id) { intervals.delete(id) },
    isForeground: options.isForeground ?? (() => true),
    completionMs: options.completionMs ?? 10000,
    unreadWindowMs: options.unreadWindowMs ?? 8000,
  })
  controller.start()
  const entries = () => controller.getSnapshot().entries
  async function settle() {
    for (let index = 0; index < 8; index += 1) await new Promise(resolve => setImmediate(resolve))
  }
  async function tick() {
    for (const callback of [...intervals.values()]) callback()
    await settle()
  }
  return { controller, service, clock, plays, notifications, closed, opened, entries, native, settle, tick }
}

const idle = { running: false, completionUnread: false }
const running = { running: true, completionUnread: false }
const finished = { running: false, completionUnread: true }

test('baseline is silent and a new completion is announced exactly once', () => {
  const h = harness({ s1: running })
  assert.equal(h.entries().length, 0)
  h.service.update({ s1: finished })
  assert.equal(h.entries().length, 1)
  assert.equal(h.entries()[0].kind, 'completion')
  assert.equal(h.entries()[0].count, 1)
  assert.deepEqual(h.plays, ['completion'])
  assert.deepEqual(h.controller.takeRevealSessions(), ['s1'])
  assert.equal(h.controller.getSnapshot().revealSeq, 1)

  h.service.update({ s1: finished })
  assert.equal(h.entries().length, 1)
  assert.deepEqual(h.plays, ['completion'])
  assert.equal(h.controller.getSnapshot().revealSeq, 1)
})

test('the reading record may arrive after the running flag without losing the alert', () => {
  const h = harness({ s1: running, s2: idle })
  h.service.update({ s1: { running: false, completionUnread: false }, s2: idle })
  assert.equal(h.entries().length, 0)
  h.service.update({
    s1: { running: false, completionUnread: true, completionFailed: true },
    s2: idle,
  })
  assert.equal(h.entries().length, 1)
  assert.equal(h.entries()[0].failed, true)
  assert.deepEqual(h.plays, ['failure'])

  // A manual "mark unread" has no recent running-end marker and stays silent.
  h.service.update({
    s1: { running: false, completionUnread: true, completionFailed: true },
    s2: { running: false, completionUnread: true },
  })
  assert.equal(h.entries().length, 1)
  assert.deepEqual(h.plays, ['failure'])
})

test('an unrelated status publication does not erase another Session waiting for its unread edge', () => {
  const quiet = { running: false, completionUnread: false }
  const h = harness({ s1: running, s2: running })
  h.service.update({ s1: quiet, s2: running })
  assert.equal(h.entries().length, 0)
  // This snapshot is only about s2. It must not wipe s1's armed completion.
  h.service.update({ s1: quiet, s2: quiet })
  h.service.update({ s1: finished, s2: quiet })
  assert.deepEqual(h.entries().map(entry => entry.sessionId), ['s1'])
  assert.deepEqual(h.plays, ['completion'])
  // s2 was also armed before s1's unread frame arrived; it must survive too.
  h.service.update({ s1: finished, s2: finished })
  assert.deepEqual(h.entries().map(entry => entry.sessionId).sort(), ['s1', 's2'])
  assert.deepEqual(h.plays, ['completion', 'completion'])
  assert.deepEqual(h.controller.getSnapshot().pendingReveal.slice().sort(), ['s1', 's2'])
})

test('a reading update arriving after the arming window does not alert', () => {
  const h = harness({ s1: running }, { unreadWindowMs: 8000 })
  h.service.update({ s1: { running: false, completionUnread: false } })
  h.clock.advance(8001)
  h.service.update({ s1: finished })
  assert.equal(h.entries().length, 0)
  assert.deepEqual(h.plays, [])
})

test('a second completed turn while already unread increments one card and announces again', () => {
  const h = harness({ s1: running })
  h.service.update({ s1: finished })
  assert.equal(h.entries()[0].count, 1)
  h.service.update({ s1: { running: true, completionUnread: true } })
  h.service.update({ s1: { running: false, completionUnread: true } })
  assert.equal(h.entries().length, 1)
  assert.equal(h.entries()[0].count, 2)
  assert.deepEqual(h.plays, ['completion', 'completion'])
  assert.equal(h.controller.getSnapshot().revealSeq, 2)
  assert.deepEqual(h.controller.getSnapshot().pendingReveal, ['s1'])
})

test('simultaneous completions keep one entry each and coalesce their cue', () => {
  const h = harness({ s1: running, s2: running, s3: running })
  h.service.update({ s1: finished, s2: finished, s3: { ...finished, completionFailed: true } })
  assert.equal(h.entries().length, 3)
  assert.deepEqual(h.entries().map(entry => entry.sessionId).sort(), ['s1', 's2', 's3'])
  assert.deepEqual(h.plays, ['failure'])
  assert.deepEqual(h.controller.getSnapshot().pendingReveal.slice().sort(), ['s1', 's2', 's3'])
  assert.deepEqual(h.controller.takeRevealSessions().sort(), ['s1', 's2', 's3'])
})

test('pending reveal survives until the sidebar consumes it', () => {
  const h = harness({ s1: running })
  h.service.update({ s1: finished })
  const first = h.controller.getSnapshot()
  assert.equal(first.revealSeq, 1)
  assert.deepEqual(first.pendingReveal, ['s1'])
  // The controller keeps the batch until a consumer that is actually ready
  // handles it. Being temporarily unable to resolve a workspace id must not
  // silently drop the reveal.
  assert.deepEqual(h.controller.takeRevealSessions(() => false), [])
  assert.deepEqual(h.controller.getSnapshot().pendingReveal, ['s1'])
  assert.deepEqual(h.controller.takeRevealSessions(() => true), ['s1'])
  assert.deepEqual(h.controller.getSnapshot().pendingReveal, [])
  h.service.update({ s1: { running: false, completionUnread: false } })
  assert.equal(h.entries().length, 0)
})

test('background completion uses one system notification and its click opens the session', () => {
  const h = harness({ s1: running }, { isForeground: () => false, titles: { s1: 'Weather' } })
  assert.equal(h.notifications.length, 0)
  h.service.update({ s1: finished })
  assert.equal(h.notifications.length, 1)
  assert.equal(h.notifications[0].title, 'attention.notifyDone')
  assert.equal(h.notifications[0].body, 'Weather')
  h.notifications[0].onClick()
  assert.deepEqual(h.opened, ['s1'])
})

test('foreground notifications stay in-app without duplicate OS notifications', () => {
  const h = harness({ s1: running }, { isForeground: () => true })
  h.service.update({ s1: finished })
  assert.equal(h.entries().length, 1)
  assert.equal(h.notifications.length, 0)
})

test('an approval temporarily hidden behind a higher-priority request returns quietly if not dismissed', () => {
  const approval = fakeRequest('a')
  const question = { kind: 'question', key: 'question:1' }
  const h = harness({ s1: idle }, { isForeground: () => false })
  h.service.update({ s1: { ...idle, pendingInteraction: approval } })
  assert.equal(h.entries().length, 1)
  assert.deepEqual(h.plays, ['approval'])
  assert.equal(h.notifications.length, 1)
  h.service.update({ s1: { ...idle, pendingInteraction: question } })
  assert.equal(h.entries().length, 0)
  h.service.update({ s1: { ...idle, pendingInteraction: approval } })
  assert.equal(h.entries().length, 1)
  assert.equal(h.entries()[0].request, approval)
  assert.deepEqual(h.plays, ['approval'], 'the same request is not announced again')
  assert.equal(h.notifications.length, 1, 'the same request does not show a second OS notification')
})

test('an approval dismissed before a higher-priority request stays dismissed when it returns', () => {
  const approval = fakeRequest('a')
  const question = { kind: 'question', key: 'question:1' }
  const h = harness({ s1: idle })
  h.service.update({ s1: { ...idle, pendingInteraction: approval } })
  h.controller.dismiss(h.entries()[0].id)
  assert.equal(h.entries().length, 0)
  h.service.update({ s1: { ...idle, pendingInteraction: question } })
  h.service.update({ s1: { ...idle, pendingInteraction: approval } })
  assert.equal(h.entries().length, 0)
  assert.deepEqual(h.plays, ['approval'])
  assert.deepEqual(approval.calls, [])
  assert.equal(approval.answerable, true)
})

test('multiple approvals stay independent and only the clicked request is answered', async () => {
  const first = fakeRequest('a1', { toolName: 'pwsh' })
  const second = fakeRequest('b1', { toolName: 'terminal' })
  const next = harness({ s1: idle, s2: idle }, { isForeground: () => true })
  next.service.update({ s1: { ...idle, pendingInteraction: first } })
  next.service.update({
    s1: { ...idle, pendingInteraction: first },
    s2: { ...idle, pendingInteraction: second },
  })
  assert.equal(next.entries().length, 2)
  const left = next.entries().find(entry => entry.sessionId === 's1')
  const right = next.entries().find(entry => entry.sessionId === 's2')
  assert.equal(left.request, first)
  assert.equal(right.request, second)
  assert.equal(left.command, '')

  const answering = next.controller.answerApproval(left.id, 'allowed-once')
  assert.equal(next.entries().find(entry => entry.id === left.id).busy, true)
  assert.equal(await answering, true)
  assert.deepEqual(first.calls, ['allowed-once'])
  assert.deepEqual(second.calls, [])
  assert.deepEqual(next.entries().map(entry => entry.id), [right.id])

  // An intermediate status snapshot still carrying the answered request must
  // not recreate its card while the next Session's card remains untouched.
  next.service.update({
    s1: { ...idle, pendingInteraction: first },
    s2: { ...idle, pendingInteraction: second },
  })
  assert.deepEqual(next.entries().map(entry => entry.id), [right.id])
  next.service.update({ s2: { ...idle, pendingInteraction: second } })
  assert.deepEqual(second.calls, [])
  assert.equal(await next.controller.answerApproval(right.id, 'rejected'), true)
  assert.deepEqual(second.calls, ['rejected'])
})

test('pending approvals already present at startup are shown quietly', () => {
  const waiting = fakeRequest('existing')
  const h = harness({ s1: { ...idle, pendingInteraction: waiting } }, { isForeground: () => false })
  assert.equal(h.entries().length, 1)
  assert.equal(h.entries()[0].request, waiting)
  assert.deepEqual(h.plays, [])
  assert.equal(h.notifications.length, 0)
})

test('two approvals answered back-to-back settle independently', async () => {
  const gates = []
  const calls = []
  const make = key => ({
    kind: 'approval', key, toolName: 'pwsh', reason: 'test', answerable: true,
    answer(decision) {
      calls.push(key + ':' + decision)
      return new Promise(resolve => { gates.push(resolve) })
    },
  })
  const first = make('a')
  const second = make('b')
  const h = harness({ s1: idle, s2: idle })
  h.service.update({ s1: { ...idle, pendingInteraction: first }, s2: { ...idle, pendingInteraction: second } })
  const firstId = h.entries().find(entry => entry.sessionId === 's1').id
  const secondId = h.entries().find(entry => entry.sessionId === 's2').id
  const one = h.controller.answerApproval(firstId, 'allowed-once')
  const two = h.controller.answerApproval(secondId, 'rejected')
  assert.deepEqual(calls.sort(), ['a:allowed-once', 'b:rejected'])
  assert.equal(h.entries().find(entry => entry.id === firstId).busy, true)
  assert.equal(h.entries().find(entry => entry.id === secondId).busy, true)
  // A second click on either locked card is ignored while the Host answers.
  assert.equal(await h.controller.answerApproval(firstId, 'rejected'), false)
  assert.equal(calls.length, 2)
  gates.splice(0).forEach(resolve => resolve())
  assert.deepEqual(await Promise.all([one, two]), [true, true])
  assert.equal(h.entries().length, 0)
})

test('an approval that is no longer answerable is not shown', () => {
  const request = fakeRequest('gone')
  request.answerable = false
  const h = harness({ s1: { ...idle, pendingInteraction: request } }, { isForeground: () => true })
  assert.equal(h.entries().length, 0)
})

test('an old card cannot answer a replacement request in the same Session', async () => {
  const old = fakeRequest('a')
  const replacement = fakeRequest('b')
  const h = harness({ s1: idle })
  h.service.update({ s1: { ...idle, pendingInteraction: old } })
  const oldEntry = h.entries()[0]
  h.service.update({ s1: { ...idle, pendingInteraction: replacement } })
  assert.equal(h.entries().length, 1)
  assert.equal(h.entries()[0].request, replacement)
  assert.equal(h.entries()[0].toolName, 'pwsh')
  assert.ok(!h.entries().some(entry => entry.id === oldEntry.id))
  assert.equal(await h.controller.answerApproval(oldEntry.id, 'allowed-once'), false)
  assert.deepEqual(old.calls, [])
  assert.deepEqual(replacement.calls, [])
  assert.equal(await h.controller.answerApproval(h.entries()[0].id, 'allowed-once'), true)
  assert.deepEqual(replacement.calls, ['allowed-once'])
})

test('a rejected decision leaves the card retryable and never retries by itself', async () => {
  const request = fakeRequest('a', { fail: true })
  const h = harness({ s1: idle })
  h.service.update({ s1: { ...idle, pendingInteraction: request } })
  const id = h.entries()[0].id
  assert.equal(await h.controller.answerApproval(id, 'allowed-once'), false)
  assert.deepEqual(request.calls, ['allowed-once'])
  assert.equal(h.entries()[0].busy, false)
  assert.equal(h.entries()[0].error, 'attention.answerFailed')
  await Promise.resolve()
  assert.equal(request.calls.length, 1)
  assert.equal(h.entries().length, 1)
})

test('dismissing an approval neither decides nor recreates it; a new request is shown', () => {
  const first = fakeRequest('a')
  const second = fakeRequest('b')
  const h = harness({ s1: idle })
  h.service.update({ s1: { ...idle, pendingInteraction: first } })
  const id = h.entries()[0].id
  h.controller.dismiss(id)
  assert.equal(h.entries().length, 0)
  assert.deepEqual(first.calls, [])
  assert.equal(first.answerable, true)
  h.service.update({ s1: { ...idle, pendingInteraction: first } })
  assert.equal(h.entries().length, 0)
  h.service.update({ s1: { ...idle, pendingInteraction: second } })
  assert.equal(h.entries().length, 1)
  assert.equal(h.entries()[0].request, second)
})

test('a completion card expires from the stack but the reveal was already delivered', () => {
  const h = harness({ s1: running }, { completionMs: 5000 })
  h.service.update({ s1: finished })
  assert.equal(h.entries().length, 1)
  h.clock.advance(4999)
  assert.equal(h.entries().length, 1)
  h.clock.advance(1)
  assert.equal(h.entries().length, 0)
  assert.equal(h.clock.pending(), 0)
  assert.equal(h.controller.getSnapshot().revealSeq, 1)

  // Expiring the card does not mean the Host-confirmed unread run was read.
  // A second completed turn in that same unread period keeps the count.
  h.service.update({ s1: { running: true, completionUnread: true } })
  h.service.update({ s1: { running: false, completionUnread: true } })
  assert.equal(h.entries().length, 1)
  assert.equal(h.entries()[0].count, 2)
  h.controller.dispose()
})

test('disabling silences everything without touching approvals; re-enabling only restores current pending approvals', async () => {
  const first = fakeRequest('a')
  const h = harness({ s1: running })
  h.service.update({ s1: finished })
  assert.equal(h.entries().length, 1)
  assert.deepEqual(h.plays, ['completion'])
  assert.equal(h.controller.setEnabled(false), true)
  assert.equal(h.entries().length, 0)
  assert.equal(h.controller.getSnapshot().enabled, false)

  h.service.update({
    s1: finished,
    s2: { ...idle, pendingInteraction: first },
    s3: running,
  })
  h.service.update({
    s1: finished,
    s2: { ...idle, pendingInteraction: first },
    s3: { ...finished },
  })
  assert.equal(h.entries().length, 0)
  assert.deepEqual(h.plays, ['completion'])

  assert.equal(h.controller.setEnabled(true), true)
  assert.equal(h.entries().length, 1)
  assert.equal(h.entries()[0].kind, 'approval')
  assert.equal(h.entries()[0].request, first)
  assert.deepEqual(h.plays, ['completion'])
  assert.equal(h.notifications.length, 0)
  assert.deepEqual(h.controller.takeRevealSessions(), [])
  assert.deepEqual(first.calls, [])
})

test('the notification permission probe reports an unavailable environment without throwing', async () => {
  const h = harness({})
  assert.equal(await h.controller.requestNotifications(), 'unsupported')
})

test('an approval also expires after exactly ten seconds without answering or rejecting', () => {
  const request = fakeRequest('a')
  const h = harness({ s1: { ...idle, pendingInteraction: request } })
  assert.equal(h.entries().length, 1)
  h.clock.advance(9999)
  assert.equal(h.entries().length, 1)
  h.clock.advance(1)
  assert.equal(h.entries().length, 0)
  assert.deepEqual(request.calls, [])
  assert.equal(request.answerable, true)
  h.service.update({ s1: { ...idle, pendingInteraction: request } })
  assert.equal(h.entries().length, 0, 'an expired reminder does not pop up again for the same pending request')
})

test('default completion lifetime is ten seconds while the sidebar unread state survives', () => {
  const h = harness({ s1: running })
  h.service.update({ s1: finished })
  assert.equal(h.entries().length, 1)
  h.clock.advance(9999)
  assert.equal(h.entries().length, 1)
  h.clock.advance(1)
  assert.equal(h.entries().length, 0)
  assert.equal(h.controller.getSnapshot().revealSeq, 1)
  assert.equal(h.controller.getSnapshot().pendingReveal.length, 1)
})

test('native probe switches to the desktop path, shows the exact payload and suppresses browser notifications', async () => {
  const native = fakeNative(true)
  const h = harness({ s1: running }, { native, titles: { s1: 'Weather' }, isForeground: () => false })
  await h.settle()
  assert.equal(h.controller.getSnapshot().nativeSupported, true)
  assert.ok(native.calls.polls >= 1)
  assert.equal(native.calls.shows.length, 0, 'a running baseline does not show a notice')

  h.service.update({ s1: finished })
  await h.settle()
  const completion = native.calls.shows.find(notice => notice.kind === 'completion')
  assert.ok(completion, 'the completion is sent to the native bridge')
  assert.equal(completion.title, 'attention.done')
  assert.equal(completion.sessionTitle, 'Weather')
  assert.equal(completion.labels.view, 'attention.view')
  assert.equal(h.notifications.length, 0, 'there is no duplicate browser toast on Desktop')
  assert.deepEqual(h.plays, ['completion'], 'the local chime still plays')

  const request = fakeRequest('a', {
    toolName: 'pwsh',
    reason: 'audit reason',
    displayReason: { zh: '允许本次操作：测试', en: 'Allow this operation' },
  })
  h.service.update({ s1: { ...idle, pendingInteraction: request } })
  await h.settle()
  const approval = native.calls.shows.find(notice => notice.kind === 'approval')
  assert.ok(approval, 'the approval is sent to the native bridge')
  assert.equal(approval.sessionTitle, 'Weather')
  assert.equal(approval.title, 'attention.approval')
  assert.equal(approval.reason, '允许本次操作：测试')
  assert.equal(approval.toolLabel, 'attention.tool')
  assert.equal(approval.labels.allow, 'attention.allowOnce')
  assert.equal(approval.labels.reject, 'attention.reject')
  assert.equal(approval.labels.details, 'attention.details')
  h.controller.dispose()
})

test('pending approvals already present at startup are pushed to the native bridge when the probe succeeds', async () => {
  const waiting = fakeRequest('waiting')
  const native = fakeNative(true)
  const h = harness({ s1: { ...idle, pendingInteraction: waiting } }, { native, titles: { s1: 'CSAPP lab' } })
  await h.settle()
  assert.equal(h.controller.getSnapshot().nativeSupported, true)
  assert.equal(native.calls.shows.length, 1)
  assert.equal(native.calls.shows[0].sessionTitle, 'CSAPP lab')
  assert.equal(native.calls.shows[0].id, h.entries()[0].id)
  assert.deepEqual(h.plays, [], 'an existing approval appears without a sound')
  h.controller.dispose()
})

test('native actions answer only their own approval and timeout never rejects', async () => {
  const native = fakeNative(true)
  const h = harness({ s1: idle, s2: idle }, { native })
  await h.settle()
  const first = fakeRequest('a')
  h.service.update({ s1: { ...idle, pendingInteraction: first } })
  await h.settle()
  const firstId = h.entries().find(entry => entry.sessionId === 's1').id
  assert.ok(native.calls.shows.some(notice => notice.id === firstId))

  native.queue({ id: firstId, action: 'allowed-once' })
  await h.tick()
  assert.deepEqual(first.calls, ['allowed-once'])
  assert.equal(h.entries().length, 0)
  assert.ok(native.calls.dismisses.includes(firstId))
  h.service.update({ s1: idle, s2: idle })

  const second = fakeRequest('b')
  h.service.update({ s2: { ...idle, pendingInteraction: second } })
  await h.settle()
  const secondId = h.entries().find(entry => entry.sessionId === 's2').id
  native.queue({ id: secondId, action: 'timeout' })
  await h.tick()
  assert.deepEqual(second.calls, [], 'timeout is not a rejection')
  assert.equal(second.answerable, true)
  assert.equal(h.entries().length, 0)
  h.service.update({ s2: { ...idle, pendingInteraction: second } })
  assert.equal(h.entries().length, 0, 'the timed-out reminder stays hidden for that request')
  h.controller.dispose()
})

test('a completion timer also dismisses its native bridge window', async () => {
  const native = fakeNative(true)
  const h = harness({ s1: running }, { native })
  await h.settle()
  h.service.update({ s1: finished })
  await h.settle()
  const id = h.entries()[0].id
  h.clock.advance(10000)
  assert.equal(h.entries().length, 0)
  assert.ok(native.calls.dismisses.includes(id))
  h.controller.dispose()
})

test('native view action dismisses its notice and opens the right session', async () => {
  const native = fakeNative(true)
  const h = harness({ s1: running }, { native })
  await h.settle()
  h.service.update({ s1: finished })
  await h.settle()
  const id = h.entries()[0].id
  native.queue({ id, action: 'view' })
  await h.tick()
  assert.deepEqual(h.opened, ['s1'])
  assert.equal(h.entries().length, 0)
  assert.ok(native.calls.dismisses.includes(id))
  h.controller.dispose()
})

test('a failed native probe keeps the in-app fallback and browser notification path', async () => {
  const native = fakeNative(false)
  const h = harness({ s1: running }, { native, isForeground: () => false, titles: { s1: 'Weather' } })
  await h.settle()
  assert.equal(h.controller.getSnapshot().nativeSupported, false)
  h.service.update({ s1: finished })
  await h.settle()
  assert.equal(native.calls.shows.length, 0)
  assert.equal(h.notifications.length, 1)
  assert.equal(h.entries().length, 1)
  h.controller.dispose()
})

test('switching alerts off clears native windows; switching on shows the still-pending approval again', async () => {
  const native = fakeNative(true)
  const waiting = fakeRequest('a')
  const h = harness({ s1: { ...idle, pendingInteraction: waiting } }, { native, titles: { s1: 'CSAPP lab' } })
  await h.settle()
  assert.equal(h.entries().length, 1)
  assert.equal(native.calls.shows.length, 1)
  h.controller.setEnabled(false)
  await h.settle()
  assert.equal(native.calls.clears, 1)
  assert.equal(h.entries().length, 0)
  h.controller.setEnabled(true)
  await h.settle()
  assert.equal(h.entries().length, 1)
  assert.equal(native.calls.shows.length, 2)
  assert.deepEqual(waiting.calls, [])
  h.controller.dispose()
})

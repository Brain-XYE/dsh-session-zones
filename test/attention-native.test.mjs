import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createNativeAttentionBridge } from '../lib/attention-native.js'

function fakeSpawner() {
  const calls = []
  const alive = new Set()
  const killed = []
  let nextPid = 42000
  function spawn(command, args, options) {
    const child = new EventEmitter()
    const pid = nextPid++
    alive.add(pid)
    child.killed = false
    child.kill = () => { child.killed = true; alive.delete(pid); return true }
    child.unref = () => {}
    const call = { command, args, options, child, pid }
    calls.push(call)
    const pidPathIndex = args.indexOf('-PidPath')
    if (pidPathIndex >= 0) {
      const pidPath = args[pidPathIndex + 1]
      // The launcher is short-lived and reports the visible window's PID.
      void fs.writeFile(pidPath, String(pid), 'utf8').then(() => {
        setImmediate(() => { call.launcherExited = true; child.emit('exit', 0) })
      })
    }
    return child
  }
  return {
    calls, spawn, alive, killed,
    exit(pid, code = 0) {
      alive.delete(pid)
      const call = calls.find(candidate => candidate.pid === pid)
      if (call && !call.launcherExited) call.child.emit('exit', code)
    },
  }
}

function argument(call, name) {
  const index = call.args.indexOf(name)
  return index < 0 ? undefined : call.args[index + 1]
}

function approvalNotice(id, extra = {}) {
  return {
    id,
    kind: 'approval',
    title: 'Authorization needed',
    sessionTitle: 'CSAPP lab',
    badge: '!',
    toolLabel: 'Tool: pwsh',
    reason: 'Allow this one operation',
    command: 'curl.exe -I https://example.invalid/',
    labels: { details: 'Details', reject: 'Reject', allow: 'Allow once' },
    ...extra,
  }
}

async function makeBridge() {
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'dsz-attn-test-'))
  const spawner = fakeSpawner()
  const bridge = createNativeAttentionBridge({
    platform: 'win32',
    supported: true,
    powershellPath: 'powershell.exe',
    scriptPath: 'attention-window.ps1',
    launcherPath: 'attention-launcher.ps1',
    spawn: spawner.spawn,
    tempDir,
    noticeMs: 10000,
    kill: pid => { spawner.alive.delete(pid); spawner.killed.push(pid); return true },
    isAlive: pid => spawner.alive.has(pid),
  })
  return { bridge, spawner, tempDir, cleanup: () => fs.rm(tempDir, { recursive: true, force: true }) }
}

async function post(bridge, body) {
  const request = new Request('http://127.0.0.1/api/dsh-session-zones/attention', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
  const response = await bridge.handleRequest(request)
  return { status: response.status, body: await response.json() }
}

test('native bridge reports capability and spawns a hidden PowerShell launcher with the window pid', async t => {
  const h = await makeBridge()
  t.after(h.cleanup)
  const capability = await h.bridge.handleRequest(new Request('http://127.0.0.1/attention'))
  assert.deepEqual(await capability.json(), { ok: true, native: true, actions: [] })

  const shown = await post(h.bridge, { op: 'show', notice: approvalNotice('approval:a') })
  assert.deepEqual(shown.body, { ok: true, native: true })
  assert.equal(h.spawner.calls.length, 1)
  const call = h.spawner.calls[0]
  assert.equal(call.command, 'powershell.exe')
  assert.equal(call.options.detached, false, 'DETACHED_PROCESS breaks WPF ShowDialog and must stay off')
  assert.equal(call.options.windowsHide, true)
  assert.equal(call.options.stdio, 'ignore')
  assert.ok(call.args.includes('Hidden'))
  assert.equal(argument(call, '-File'), 'attention-launcher.ps1')
  assert.equal(argument(call, '-WindowScript'), 'attention-window.ps1')
  assert.equal(h.bridge._windows.get('approval:a').pid, call.pid)

  const payload = JSON.parse(await fs.readFile(argument(call, '-PayloadPath'), 'utf8'))
  assert.equal(payload.kind, 'approval')
  assert.equal(payload.sessionTitle, 'CSAPP lab')
  assert.equal(payload.command, 'curl.exe -I https://example.invalid/')
  assert.equal(payload.width, 440)
  assert.equal(payload.height, undefined, 'native window height is measured from its actual content')
  assert.equal(payload.bottomOffset, undefined, 'native windows stack from their real window rectangles')
  assert.equal(payload.timeoutMs, 10000)
})

test('native payloads do not carry fixed heights, so each WPF window can fit its own content', async t => {
  const h = await makeBridge()
  t.after(h.cleanup)
  await post(h.bridge, { op: 'show', notice: approvalNotice('approval:a') })
  await post(h.bridge, { op: 'show', notice: { ...approvalNotice('completion:b'), kind: 'completion', title: 'Complete', labels: { view: 'View' } } })
  await post(h.bridge, { op: 'show', notice: approvalNotice('approval:c') })
  const payloads = await Promise.all(h.spawner.calls.map(async call => JSON.parse(await fs.readFile(argument(call, '-PayloadPath'), 'utf8'))))
  assert.ok(payloads.every(payload => payload.width === 440 && payload.height === undefined && payload.bottomOffset === undefined))
  assert.ok(payloads.every(payload => payload.timeoutMs === 10000))
  assert.equal(h.bridge.activeCount(), 3)
})

test('an action result is queued once and drained by poll', async t => {
  const h = await makeBridge()
  t.after(h.cleanup)
  await post(h.bridge, { op: 'show', notice: approvalNotice('approval:a') })
  const call = h.spawner.calls[0]
  await fs.writeFile(argument(call, '-ResultPath'), JSON.stringify({ id: 'approval:a', action: 'allowed-once' }), 'utf8')
  const polled = await post(h.bridge, { op: 'poll' })
  assert.deepEqual(polled.body, { ok: true, native: true, actions: [{ id: 'approval:a', action: 'allowed-once' }] })
  assert.equal(h.bridge.activeCount(), 0)
  assert.deepEqual((await post(h.bridge, { op: 'poll' })).body.actions, [])
  assert.equal(await fs.stat(argument(call, '-ResultPath')).then(() => true, () => false), false)
})

test('a window that disappears without a result becomes a dismiss action; timeout stays a timeout', async t => {
  const h = await makeBridge()
  t.after(h.cleanup)
  await post(h.bridge, { op: 'show', notice: approvalNotice('approval:lost') })
  h.spawner.exit(h.bridge._windows.get('approval:lost').pid, 1)
  await post(h.bridge, { op: 'show', notice: approvalNotice('approval:timeout') })
  const timed = h.spawner.calls[1]
  await fs.writeFile(argument(timed, '-ResultPath'), JSON.stringify({ id: 'approval:timeout', action: 'timeout' }), 'utf8')
  assert.deepEqual((await post(h.bridge, { op: 'poll' })).body.actions, [
    { id: 'approval:lost', action: 'lost' },
    { id: 'approval:timeout', action: 'timeout' },
  ])
})

test('host dismiss and clear terminate windows without producing lost actions', async t => {
  const h = await makeBridge()
  t.after(h.cleanup)
  await post(h.bridge, { op: 'show', notice: approvalNotice('approval:a') })
  await post(h.bridge, { op: 'show', notice: approvalNotice('approval:b') })
  const firstPid = h.bridge._windows.get('approval:a').pid
  const secondPid = h.bridge._windows.get('approval:b').pid
  await post(h.bridge, { op: 'dismiss', id: 'approval:a' })
  assert.deepEqual(h.spawner.killed, [firstPid])
  assert.equal(h.spawner.alive.has(firstPid), false)
  assert.equal(h.bridge.activeCount(), 1)
  await post(h.bridge, { op: 'clear' })
  assert.deepEqual(h.spawner.killed, [firstPid, secondPid])
  assert.equal(h.spawner.alive.has(secondPid), false)
  assert.deepEqual((await post(h.bridge, { op: 'poll' })).body.actions, [])
  assert.equal(h.bridge.activeCount(), 0)
})

test('re-showing the same id replaces its window and reuses the bottom slot', async t => {
  const h = await makeBridge()
  t.after(h.cleanup)
  await post(h.bridge, { op: 'show', notice: approvalNotice('approval:a') })
  const oldPid = h.bridge._windows.get('approval:a').pid
  await post(h.bridge, { op: 'show', notice: { ...approvalNotice('approval:a'), kind: 'completion', title: 'Done', labels: { view: 'View' } } })
  assert.equal(h.spawner.calls.length, 2)
  assert.deepEqual(h.spawner.killed, [oldPid])
  const payload = JSON.parse(await fs.readFile(argument(h.spawner.calls[1], '-PayloadPath'), 'utf8'))
  assert.equal(payload.kind, 'completion')
  assert.deepEqual((await post(h.bridge, { op: 'poll' })).body.actions, [])
  assert.equal(h.bridge.activeCount(), 1)
})

test('unsupported platforms answer native:false without spawning', async () => {
  const spawner = fakeSpawner()
  const bridge = createNativeAttentionBridge({ platform: 'linux', supported: false, spawn: spawner.spawn })
  const shown = await post(bridge, { op: 'show', notice: approvalNotice('approval:a') })
  assert.deepEqual(shown.body, { ok: false, native: false, error: 'unsupported' })
  assert.equal(spawner.calls.length, 0)
  assert.deepEqual((await post(bridge, { op: 'poll' })).body, { ok: true, native: false, actions: [] })
  bridge.dispose()
})

test('notice text and labels are bounded and malformed requests are rejected', async t => {
  const h = await makeBridge()
  t.after(h.cleanup)
  const shown = await post(h.bridge, {
    op: 'show',
    notice: approvalNotice('approval:long', { sessionTitle: 'x'.repeat(999), reason: 'r'.repeat(9999), command: 'c'.repeat(9999) }),
  })
  assert.equal(shown.body.ok, true)
  const payload = JSON.parse(await fs.readFile(argument(h.spawner.calls[0], '-PayloadPath'), 'utf8'))
  assert.equal(payload.sessionTitle.length, 240)
  assert.equal(payload.reason.length, 1600)
  assert.equal(payload.command.length, 1600)
  assert.equal((await post(h.bridge, { op: 'show', notice: { id: 'x', kind: 'other' } })).status, 500)
  assert.equal((await post(h.bridge, { op: 'unknown' })).status, 400)
  assert.equal((await h.bridge.handleRequest(new Request('http://localhost/a', { method: 'PUT' }))).status, 405)
})

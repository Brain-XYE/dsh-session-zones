import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { apply } from '../lib/index.js'

async function harness() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'dsh-session-zones-'))
  const previous = process.env.DSH_HOME
  process.env.DSH_HOME = root
  let route
  const ctx = {
    effect: (fn) => { fn(); return () => {} },
    connection: {
      fetch: {
        register: (candidate) => { route = candidate; return async () => {} },
      },
    },
  }
  apply(ctx)
  assert.ok(route, 'host route registered')
  const call = (init) => route.fetch(new Request('http://127.0.0.1/api/dsh-session-zones/state', init))
  return {
    root,
    call,
    async dispose() {
      if (previous === undefined) delete process.env.DSH_HOME
      else process.env.DSH_HOME = previous
      await fs.rm(root, { recursive: true, force: true })
    },
  }
}

const groups = [{ id: 'g1', name: '课程学习', parentId: null, order: 0 }]

test('host state route round-trips and enforces revisions', async () => {
  const env = await harness()
  try {
    const empty = await env.call({ method: 'GET' })
    assert.equal(empty.status, 200)
    assert.deepEqual(await empty.json(), {
      version: 1, revision: 0, groups: [], assignments: {}, pinnedGroupIds: [], sessionOrder: {}, updatedAt: 0,
    })

    const created = await env.call({
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        baseRevision: 0,
        state: { version: 1, groups, assignments: { 'session-1': 'g1' } },
      }),
    })
    assert.equal(created.status, 200)
    const saved = await created.json()
    assert.equal(saved.revision, 1)
    assert.equal(saved.groups[0].name, '课程学习')

    const stale = await env.call({
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        baseRevision: 0,
        state: { version: 1, groups: [], assignments: {} },
      }),
    })
    assert.equal(stale.status, 409)
    const current = await stale.json()
    assert.equal(current.revision, 1)
    assert.equal(current.groups.length, 1)

    const read = await env.call({ method: 'GET' })
    assert.equal((await read.json()).revision, 1)

    const renamed = await env.call({
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        baseRevision: 1,
        state: { version: 1, groups: [{ ...groups[0], name: '课程学习（新）' }], assignments: { 'session-1': 'g1' } },
      }),
    })
    assert.equal(renamed.status, 200)
    assert.equal((await renamed.json()).revision, 2)
    const replaced = await env.call({ method: 'GET' })
    assert.equal((await replaced.json()).groups[0].name, '课程学习（新）')
  } finally {
    await env.dispose()
  }
})

test('host rejects invalid states without touching the file', async () => {
  const env = await harness()
  try {
    const bad = await env.call({
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        baseRevision: 0,
        state: { version: 1, groups: [{ id: 'x', name: 'X', parentId: 'missing', order: 0 }], assignments: {} },
      }),
    })
    assert.equal(bad.status, 400)
    const read = await env.call({ method: 'GET' })
    assert.equal((await read.json()).revision, 0)
  } finally {
    await env.dispose()
  }
})

test('host recovers from a corrupt state file', async () => {
  const env = await harness()
  try {
    const directory = path.join(env.root, 'storages', 'dsh-session-zones')
    await fs.mkdir(directory, { recursive: true })
    await fs.writeFile(path.join(directory, 'state.json'), '{not json', 'utf8')
    const read = await env.call({ method: 'GET' })
    assert.equal(read.status, 200)
    assert.equal((await read.json()).revision, 0)
    const names = await fs.readdir(directory)
    assert.ok(names.some(name => name.startsWith('state.corrupt-')))
  } finally {
    await env.dispose()
  }
})

test('host reads the pre-1.0 state directory without moving it', async () => {
  const env = await harness()
  try {
    const legacyDirectory = path.join(env.root, 'storages', 'dsh-session-groups')
    await fs.mkdir(legacyDirectory, { recursive: true })
    const legacyState = {
      version: 1,
      revision: 7,
      groups,
      assignments: { 'session-1': 'g1' },
      pinnedGroupIds: ['g1'],
      updatedAt: 1,
    }
    await fs.writeFile(path.join(legacyDirectory, 'state.json'), JSON.stringify(legacyState), 'utf8')

    const read = await env.call({ method: 'GET' })
    const state = await read.json()
    assert.equal(state.revision, 7)
    assert.deepEqual(state.pinnedGroupIds, ['g1'])

    // Read-through only: the legacy file keeps its bytes.
    const legacyRaw = JSON.parse(await fs.readFile(path.join(legacyDirectory, 'state.json'), 'utf8'))
    assert.equal(legacyRaw.revision, 7)

    const saved = await env.call({
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        baseRevision: 7,
        state: { version: 1, groups, assignments: { 'session-1': 'g1' }, pinnedGroupIds: ['g1'] },
      }),
    })
    assert.equal(saved.status, 200)
    assert.equal((await saved.json()).revision, 8)

    const newFile = path.join(env.root, 'storages', 'dsh-session-zones', 'state.json')
    assert.equal(JSON.parse(await fs.readFile(newFile, 'utf8')).revision, 8)
  } finally {
    await env.dispose()
  }
})

test('host keeps sessionOrder and a rollback copy of the previous state', async () => {
  const env = await harness()
  try {
    const first = await env.call({
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        baseRevision: 0,
        state: {
          version: 1,
          groups,
          assignments: { 'session-1': 'g1' },
          sessionOrder: { g1: ['session-1'] },
        },
      }),
    })
    assert.equal(first.status, 200)
    const saved = await first.json()
    assert.deepEqual(saved.sessionOrder, { g1: ['session-1'] })

    const second = await env.call({
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        baseRevision: 1,
        state: {
          version: 1,
          groups: [{ ...groups[0], name: '课程学习（新）' }],
          assignments: { 'session-1': 'g1' },
          sessionOrder: { g1: ['session-1'] },
        },
      }),
    })
    assert.equal(second.status, 200)

    const directory = path.join(env.root, 'storages', 'dsh-session-zones')
    const previous = JSON.parse(await fs.readFile(path.join(directory, 'state.prev.json'), 'utf8'))
    assert.equal(previous.groups[0].name, '课程学习')
    assert.equal(previous.revision, 1)
  } finally {
    await env.dispose()
  }
})

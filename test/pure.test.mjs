import test from 'node:test'
import assert from 'node:assert/strict'
import {
  LOOSE_ID,
  MAX_DEPTH,
  STATE_VERSION,
  applyGroupOrder,
  buildForest,
  descendantIds,
  emptyState,
  groupCounts,
  groupPath,
  hiddenGroupRoot,
  insertRelative,
  isLooseContainerId,
  looseContainerId,
  normalizeName,
  parseSearchTokens,
  pruneAssignments,
  revealKeysForSession,
  splitLooseOrder,
  validateState,
  withoutSessionFromOrder,
  wouldCycle,
} from '../src/pure.mjs'

function stateWith(groups, assignments = {}) {
  return { version: STATE_VERSION, revision: 0, groups, assignments, updatedAt: 0 }
}

test('empty state is valid', () => {
  const checked = validateState(emptyState())
  assert.equal(checked.ok, true)
  assert.deepEqual(checked.state.groups, [])
  assert.deepEqual(checked.state.assignments, {})
})

test('trims names and accepts arbitrary depth', () => {
  const checked = validateState(stateWith([
    { id: 'a', name: '  课程   学习 ', parentId: null, order: 0 },
    { id: 'b', name: 'csapp', parentId: 'a', order: 0 },
    { id: 'c', name: ' 拆炸弹 ', parentId: 'b', order: 0 },
  ]))
  assert.equal(checked.ok, true)
  assert.equal(checked.state.groups[0].name, '课程 学习')
  assert.equal(checked.state.groups[2].name, '拆炸弹')
})

test('rejects duplicate ids', () => {
  const checked = validateState(stateWith([
    { id: 'a', name: 'A', parentId: null, order: 0 },
    { id: 'a', name: 'B', parentId: null, order: 1 },
  ]))
  assert.equal(checked.ok, false)
  assert.match(checked.error, /duplicate/i)
})

test('rejects missing parents', () => {
  const checked = validateState(stateWith([
    { id: 'a', name: 'A', parentId: 'nope', order: 0 },
  ]))
  assert.equal(checked.ok, false)
  assert.match(checked.error, /missing parent/i)
})

test('rejects cycles', () => {
  const checked = validateState(stateWith([
    { id: 'a', name: 'A', parentId: 'b', order: 0 },
    { id: 'b', name: 'B', parentId: 'a', order: 1 },
  ]))
  assert.equal(checked.ok, false)
  assert.match(checked.error, /cycle/i)
})

test('rejects excessive depth', () => {
  const groups = []
  for (let index = 0; index <= MAX_DEPTH; index += 1) {
    groups.push({ id: `g${index}`, name: `g${index}`, parentId: index === 0 ? null : `g${index - 1}`, order: index })
  }
  const checked = validateState(stateWith(groups))
  assert.equal(checked.ok, false)
  assert.match(checked.error, /too deep/i)
})

test('rejects assignments to unknown groups', () => {
  const checked = validateState(stateWith(
    [{ id: 'a', name: 'A', parentId: null, order: 0 }],
    { 'session-1': 'nope' },
  ))
  assert.equal(checked.ok, false)
  assert.match(checked.error, /unknown group/i)
})

test('rejects unsafe assignment keys', () => {
  const checked = validateState({
    version: 1,
    groups: [{ id: 'a', name: 'A', parentId: null, order: 0 }],
    assignments: JSON.parse('{"__proto__":"a"}'),
  })
  assert.equal(checked.ok, false)
})

test('pinned group ids are validated and pruned', () => {
  const checked = validateState({
    version: 1,
    groups: [
      { id: 'a', name: 'A', parentId: null, order: 0 },
      { id: 'b', name: 'B', parentId: null, order: 1 },
    ],
    assignments: {},
    pinnedGroupIds: ['b', 'gone', 'b'],
  })
  assert.equal(checked.ok, true)
  assert.deepEqual(checked.state.pinnedGroupIds, ['b'])
  assert.equal(validateState({
    version: 1,
    groups: [],
    assignments: {},
    pinnedGroupIds: 'nope',
  }).ok, false)
})

test('pinned groups lead their siblings', () => {
  const forest = buildForest([
    { id: 'a', name: 'A', parentId: null, order: 0 },
    { id: 'b', name: 'B', parentId: null, order: 1 },
    { id: 'a1', name: 'A1', parentId: 'a', order: 0 },
    { id: 'a2', name: 'A2', parentId: 'a', order: 1 },
  ], ['b', 'a2'])
  assert.deepEqual(forest.map(node => node.group.id), ['b', 'a'])
  assert.deepEqual(forest[1].children.map(node => node.group.id), ['a2', 'a1'])
})

test('buildForest sorts by order then name', () => {
  const forest = buildForest([
    { id: 'b', name: 'B', parentId: null, order: 3 },
    { id: 'a', name: 'A', parentId: null, order: 3 },
    { id: 'c', name: 'C', parentId: null, order: 1 },
    { id: 'b1', name: 'B1', parentId: 'b', order: 2 },
    { id: 'b2', name: 'B2', parentId: 'b', order: 1 },
  ])
  assert.deepEqual(forest.map(node => node.group.id), ['c', 'a', 'b'])
  assert.deepEqual(forest[2].children.map(node => node.group.id), ['b2', 'b1'])
})

test('descendantIds and wouldCycle', () => {
  const groups = [
    { id: 'a', name: 'A', parentId: null, order: 0 },
    { id: 'b', name: 'B', parentId: 'a', order: 0 },
    { id: 'c', name: 'C', parentId: 'b', order: 0 },
  ]
  assert.deepEqual(descendantIds(groups, 'a').sort(), ['b', 'c'])
  assert.equal(wouldCycle(groups, 'a', 'c'), true)
  assert.equal(wouldCycle(groups, 'c', 'a'), false)
  assert.equal(wouldCycle(groups, 'a', null), false)
})

test('groupPath walks to the root', () => {
  const groups = [
    { id: 'a', name: '课程学习', parentId: null, order: 0 },
    { id: 'b', name: 'csapp', parentId: 'a', order: 0 },
  ]
  assert.equal(groupPath(groups, 'b'), '课程学习 / csapp')
})

test('pruneAssignments drops dead ids', () => {
  const pruned = pruneAssignments(
    { s1: 'a', s2: 'gone', s3: 'b' },
    ['a'],
    ['s1', 's2', 's3'],
  )
  assert.deepEqual(pruned, { s1: 'a' })
})

test('groupCounts includes descendants', () => {
  const groups = [
    { id: 'a', name: 'A', parentId: null, order: 0 },
    { id: 'b', name: 'B', parentId: 'a', order: 0 },
  ]
  const counts = groupCounts(buildForest(groups), { s1: 'b', s2: 'a' }, ['s1', 's2'])
  assert.equal(counts.get('b'), 1)
  assert.equal(counts.get('a'), 2)
})

test('normalizeName collapses whitespace', () => {
  assert.equal(normalizeName('  a\t b\nc '), 'a b c')
  assert.equal(normalizeName(undefined), '')
})

test('empty state is version 2 with empty order and hidden folders', () => {
  assert.deepEqual(emptyState().sessionOrder, {})
  assert.deepEqual(emptyState().hiddenGroupIds, [])
  assert.equal(emptyState().version, STATE_VERSION)
  assert.deepEqual(validateState(emptyState()).state.sessionOrder, {})
})

test('sessionOrder is validated, pruned and de-duplicated', () => {
  const groups = [
    { id: 'a', name: 'A', parentId: null, order: 0 },
    { id: 'b', name: 'B', parentId: 'a', order: 0 },
  ]
  const checked = validateState({
    version: 1,
    groups,
    assignments: { s1: 'b', s2: 'a' },
    sessionOrder: {
      a: ['s2', 's1', 's2'],
      gone: ['s9'],
      [LOOSE_ID]: ['s3'],
    },
  })
  assert.equal(checked.ok, true)
  assert.deepEqual(checked.state.sessionOrder, { a: ['s2', 's1'], [LOOSE_ID]: ['s3'] })
  assert.equal(validateState({ version: 1, groups, assignments: {}, sessionOrder: [] }).ok, false)
  assert.equal(validateState({ version: 1, groups, assignments: {}, sessionOrder: { a: 's1' } }).ok, false)
  assert.equal(validateState({ version: 1, groups, assignments: {}, sessionOrder: { a: [1] } }).ok, false)
})

test('search tokens split on whitespace, lower-case, de-duplicate and cap at five', () => {
  assert.deepEqual(parseSearchTokens('  无人机　侦察  无人机 '), ['无人机', '侦察'])
  assert.deepEqual(parseSearchTokens(''), [])
  assert.deepEqual(parseSearchTokens('a b c d e f g'), ['a', 'b', 'c', 'd', 'e'])
})

test('insertRelative moves an id before or after a target', () => {
  assert.deepEqual(insertRelative(['a', 'b', 'c'], 'c', 'b', 'before'), ['a', 'c', 'b'])
  assert.deepEqual(insertRelative(['a', 'b', 'c'], 'a', 'b', 'after'), ['b', 'a', 'c'])
  assert.deepEqual(insertRelative(['a', 'b'], 'c', 'a', 'before'), ['c', 'a', 'b'])
  assert.equal(insertRelative(['a', 'b'], 'a', 'a', 'before'), null)
  assert.equal(insertRelative(['a', 'b'], 'a', 'missing', 'after'), null)
})

test('applyGroupOrder re-parents and renumbers the destination siblings', () => {
  const groups = [
    { id: 'p', name: 'P', parentId: null, order: 0 },
    { id: 'x', name: 'X', parentId: null, order: 1 },
    { id: 'y', name: 'Y', parentId: null, order: 2 },
  ]
  // Move y into p as its child.
  const nested = applyGroupOrder(groups, 'y', 'p', ['y'])
  assert.deepEqual(nested.map(group => [group.id, group.parentId, group.order]), [
    ['p', null, 0],
    ['x', null, 1],
    ['y', 'p', 0],
  ])
  // Reorder top-level siblings: p, x, y -> y, p, x.
  const reordered = applyGroupOrder(groups, 'y', null, ['y', 'p', 'x'])
  assert.deepEqual(reordered.map(group => [group.id, group.parentId, group.order]), [
    ['p', null, 1],
    ['x', null, 2],
    ['y', null, 0],
  ])
  assert.equal(applyGroupOrder(groups, 'y', 'p', ['y', 'missing']), null)
  assert.equal(applyGroupOrder(groups, 'y', 'gone', ['y']), null)
})

test('withoutSessionFromOrder drops a session from every container', () => {
  assert.deepEqual(withoutSessionFromOrder({ a: ['s1', 's2'], [LOOSE_ID]: ['s3'] }, 's1'), {
    a: ['s2'],
    [LOOSE_ID]: ['s3'],
  })
})

test('version 1 state migrates to version 2 without losing user data', () => {
  const checked = validateState({
    version: 1,
    revision: 9,
    groups: [{ id: 'a', name: 'A', parentId: null, order: 0 }],
    assignments: { s1: 'a' },
    pinnedGroupIds: ['a'],
    sessionOrder: { a: ['s1'], [LOOSE_ID]: ['s2'] },
    updatedAt: 123,
  })
  assert.equal(checked.ok, true)
  assert.equal(checked.state.version, STATE_VERSION)
  assert.deepEqual(checked.state.groups, [{ id: 'a', name: 'A', parentId: null, order: 0 }])
  assert.deepEqual(checked.state.assignments, { s1: 'a' })
  assert.deepEqual(checked.state.pinnedGroupIds, ['a'])
  assert.deepEqual(checked.state.hiddenGroupIds, [])
  assert.deepEqual(checked.state.sessionOrder, { a: ['s1'], [LOOSE_ID]: ['s2'] })
  assert.equal(checked.state.revision, 9)
  assert.equal(checked.state.updatedAt, 123)
  assert.equal(validateState({ version: 3, groups: [], assignments: {} }).ok, false)
})

test('hiddenGroupIds are validated, pruned and de-duplicated', () => {
  const checked = validateState({
    version: STATE_VERSION,
    groups: [
      { id: 'a', name: 'A', parentId: null, order: 0 },
      { id: 'b', name: 'B', parentId: 'a', order: 0 },
    ],
    assignments: {},
    hiddenGroupIds: ['b', 'gone', 'b'],
  })
  assert.equal(checked.ok, true)
  assert.deepEqual(checked.state.hiddenGroupIds, ['b'])
  assert.equal(validateState({
    version: STATE_VERSION,
    groups: [],
    assignments: {},
    hiddenGroupIds: 'b',
  }).ok, false)
})

test('per-workspace Loose containers are accepted while the exact legacy key stays reserved', () => {
  const container = looseContainerId('ws-1')
  assert.equal(container, LOOSE_ID + ':ws-1')
  assert.equal(isLooseContainerId(container), true)
  assert.equal(isLooseContainerId(LOOSE_ID), true)
  assert.equal(isLooseContainerId('a'), false)
  const checked = validateState({
    version: STATE_VERSION,
    groups: [{ id: 'a', name: 'A', parentId: null, order: 0 }],
    assignments: {},
    sessionOrder: { [container]: ['s1'] },
  })
  assert.equal(checked.ok, true)
  assert.deepEqual(checked.state.sessionOrder, { [container]: ['s1'] })
  assert.equal(validateState({
    version: STATE_VERSION,
    groups: [{ id: LOOSE_ID, name: 'bad', parentId: null, order: 0 }],
    assignments: {},
  }).ok, false)
  assert.equal(validateState({
    version: STATE_VERSION,
    groups: [{ id: container, name: 'legacy id', parentId: null, order: 0 }],
    assignments: {},
  }).ok, true)
})

test('splitLooseOrder splits legacy order by workspace and keeps unknown entries', () => {
  const map = new Map([['s1', 'w1'], ['s2', 'w2'], ['s3', 'w1']])
  const next = splitLooseOrder({
    [LOOSE_ID]: ['s2', 's1', 's3', 'missing'],
    a: ['s1'],
  }, map)
  assert.deepEqual(next[looseContainerId('w1')], ['s3'])
  assert.deepEqual(next[looseContainerId('w2')], ['s2'])
  assert.deepEqual(next[LOOSE_ID], ['missing'])
  assert.deepEqual(next.a, ['s1'])
  assert.deepEqual(splitLooseOrder({ a: ['s1'] }, map), { a: ['s1'] })
})

test('hiddenGroupRoot finds the nearest hidden self or ancestor', () => {
  const groups = [
    { id: 'a', name: 'A', parentId: null, order: 0 },
    { id: 'b', name: 'B', parentId: 'a', order: 0 },
    { id: 'c', name: 'C', parentId: 'b', order: 0 },
    { id: 'd', name: 'D', parentId: null, order: 1 },
  ]
  assert.equal(hiddenGroupRoot(groups, ['a'], 'c'), 'a')
  assert.equal(hiddenGroupRoot(groups, ['b'], 'c'), 'b')
  assert.equal(hiddenGroupRoot(groups, ['a', 'b'], 'c'), 'b')
  assert.equal(hiddenGroupRoot(groups, ['a'], 'd'), null)
})

test('revealKeysForSession opens the assigned branch or the workspace temporary area', () => {
  const groups = [
    { id: 'a', name: 'A', parentId: null, order: 0 },
    { id: 'b', name: 'B', parentId: 'a', order: 0 },
    { id: 'c', name: 'C', parentId: 'b', order: 0 },
    { id: 'd', name: 'D', parentId: null, order: 1 },
  ]
  const state = { groups, assignments: { assigned: 'c', orphan: 'gone' }, hiddenGroupIds: [] }
  assert.deepEqual(new Set(revealKeysForSession('assigned', state, 'w1')), new Set(['a', 'b', 'c']))
  assert.deepEqual(revealKeysForSession('loose', state, 'w1'), [looseContainerId('w1')])
  assert.deepEqual(revealKeysForSession('loose', state, undefined), [LOOSE_ID])
  assert.deepEqual(revealKeysForSession('orphan', state, 'w1'), [looseContainerId('w1')])

  const hiddenChild = { ...state, hiddenGroupIds: ['b'] }
  assert.deepEqual(revealKeysForSession('assigned', hiddenChild, 'w1'), [])
  const hiddenSelf = { ...state, hiddenGroupIds: ['c'] }
  assert.deepEqual(revealKeysForSession('assigned', hiddenSelf, 'w1'), [])
  const hiddenOther = { ...state, hiddenGroupIds: ['d'] }
  assert.deepEqual(new Set(revealKeysForSession('assigned', hiddenOther, 'w1')), new Set(['a', 'b', 'c']))
})

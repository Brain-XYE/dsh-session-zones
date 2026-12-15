/**
 * Pure models for the session-zones plugin.
 *
 * This module has no runtime imports: the client build inlines it, and the Host
 * half imports it for the same validation rules. Keep every function pure so it
 * can be tested with `node --test`.
 */

export const STATE_VERSION = 1
export const MAX_GROUPS = 500
export const MAX_ASSIGNMENTS = 5000
export const MAX_DEPTH = 32
export const MAX_NAME_LENGTH = 60
export const MAX_ID_LENGTH = 64
/** Container id used for sessions that are not assigned to any zone. */
export const LOOSE_ID = '__loose__'
/** Upper bound of whitespace-separated search keywords. */
export const MAX_SEARCH_TOKENS = 5

/** A fresh, empty state. */
export function emptyState() {
  return {
    version: STATE_VERSION,
    revision: 0,
    groups: [],
    assignments: {},
    pinnedGroupIds: [],
    sessionOrder: {},
    updatedAt: 0,
  }
}

function invalid(error) {
  return { ok: false, error }
}

/** Collapse whitespace and trim a group name. */
export function normalizeName(value) {
  return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : ''
}

/** Whether `newParentId` would put `groupId` below itself. */
export function wouldCycle(groups, groupId, newParentId) {
  if (newParentId === null || newParentId === undefined) return false
  if (newParentId === groupId) return true
  return descendantIds(groups, groupId).includes(newParentId)
}

/** All descendant group ids (excluding the group itself). */
export function descendantIds(groups, groupId) {
  const children = new Map()
  for (const group of groups) {
    const list = children.get(group.parentId) ?? []
    list.push(group)
    children.set(group.parentId, list)
  }
  const out = []
  const stack = [...(children.get(groupId) ?? [])]
  const seen = new Set()
  while (stack.length > 0) {
    const group = stack.pop()
    if (seen.has(group.id)) continue
    seen.add(group.id)
    out.push(group.id)
    for (const child of children.get(group.id) ?? []) stack.push(child)
  }
  return out
}

/** Display path from the top-level group down to `groupId`. */
export function groupPath(groups, groupId) {
  const byId = new Map(groups.map(group => [group.id, group]))
  const names = []
  let cursor = byId.get(groupId)
  const seen = new Set()
  while (cursor !== undefined && !seen.has(cursor.id)) {
    seen.add(cursor.id)
    names.unshift(cursor.name)
    cursor = cursor.parentId === null ? undefined : byId.get(cursor.parentId)
  }
  return names.join(' / ')
}

/** Case-insensitive sibling name conflict, excluding the edited group. */
export function siblingNameConflict(groups, parentId, name, excludeId) {
  const normalized = normalizeName(name).toLocaleLowerCase()
  return groups.some(group => group.parentId === parentId
    && group.id !== excludeId
    && group.name.toLocaleLowerCase() === normalized)
}

/**
 * Validate and normalize a persisted or posted state.
 * @returns `{ ok: true, state }` or `{ ok: false, error }`.
 */
export function validateState(raw) {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return invalid('state must be an object')
  const version = raw.version === undefined ? STATE_VERSION : raw.version
  if (version !== STATE_VERSION) return invalid(`unsupported state version: ${String(version)}`)
  if (!Array.isArray(raw.groups)) return invalid('groups must be an array')
  if (raw.groups.length > MAX_GROUPS) return invalid(`too many groups (max ${MAX_GROUPS})`)

  const groups = []
  const ids = new Set()
  for (let index = 0; index < raw.groups.length; index += 1) {
    const input = raw.groups[index]
    if (input === null || typeof input !== 'object' || Array.isArray(input)) return invalid('invalid group row')
    const id = typeof input.id === 'string' ? input.id.trim() : ''
    if (id === '' || id.length > MAX_ID_LENGTH) return invalid('invalid group id')
    if (id === LOOSE_ID) return invalid('group id is reserved')
    if (ids.has(id)) return invalid(`duplicate group id: ${id}`)
    ids.add(id)
    const name = normalizeName(input.name)
    if (name === '') return invalid('group name must not be empty')
    if ([...name].length > MAX_NAME_LENGTH) return invalid(`group name is too long (max ${MAX_NAME_LENGTH})`)
    const parentId = input.parentId === undefined || input.parentId === null
      ? null
      : (typeof input.parentId === 'string' ? input.parentId : undefined)
    if (parentId === undefined) return invalid('invalid group parentId')
    const order = Number.isFinite(input.order) ? input.order : index
    groups.push({ id, name, parentId, order })
  }

  for (const group of groups) {
    if (group.parentId !== null && !ids.has(group.parentId)) {
      return invalid(`missing parent group: ${group.parentId}`)
    }
  }

  const byId = new Map(groups.map(group => [group.id, group]))
  for (const group of groups) {
    let cursor = group
    let depth = 1
    const chain = new Set()
    while (cursor.parentId !== null) {
      if (chain.has(cursor.id)) return invalid(`group cycle at ${cursor.id}`)
      chain.add(cursor.id)
      const parent = byId.get(cursor.parentId)
      if (parent === undefined) return invalid(`missing parent group: ${cursor.parentId}`)
      cursor = parent
      depth += 1
      if (depth > MAX_DEPTH) return invalid(`group nesting is too deep (max ${MAX_DEPTH})`)
    }
  }

  const rawAssignments = raw.assignments
  if (rawAssignments !== undefined && rawAssignments !== null
    && (typeof rawAssignments !== 'object' || Array.isArray(rawAssignments))) {
    return invalid('assignments must be an object')
  }
  const assignments = {}
  for (const [sessionId, groupId] of Object.entries(rawAssignments ?? {})) {
    if (sessionId === '' || sessionId.length > 200) return invalid('invalid session id in assignments')
    if (sessionId === '__proto__' || sessionId === 'constructor' || sessionId === 'prototype') {
      return invalid('invalid session id in assignments')
    }
    if (typeof groupId !== 'string' || !ids.has(groupId)) return invalid(`unknown group in assignments: ${groupId}`)
    assignments[sessionId] = groupId
  }
  if (Object.keys(assignments).length > MAX_ASSIGNMENTS) {
    return invalid(`too many assignments (max ${MAX_ASSIGNMENTS})`)
  }

  // Optional manual session order, keyed by container (a zone id or LOOSE_ID).
  // Unknown containers are pruned (a zone was removed); a session may only be
  // listed once, so a stale copy in another container is ignored.
  const rawSessionOrder = raw.sessionOrder
  if (rawSessionOrder !== undefined && rawSessionOrder !== null
    && (typeof rawSessionOrder !== 'object' || Array.isArray(rawSessionOrder))) {
    return invalid('sessionOrder must be an object')
  }
  const sessionOrder = {}
  const orderedSessions = new Set()
  let orderedTotal = 0
  for (const [containerId, list] of Object.entries(rawSessionOrder ?? {})) {
    if (containerId === '__proto__' || containerId === 'constructor' || containerId === 'prototype') {
      return invalid('invalid container id in sessionOrder')
    }
    if (containerId !== LOOSE_ID && !ids.has(containerId)) continue
    if (!Array.isArray(list)) return invalid(`invalid sessionOrder list for ${containerId}`)
    const order = []
    for (const sessionId of list) {
      if (typeof sessionId !== 'string' || sessionId === '' || sessionId.length > 200) {
        return invalid('invalid session id in sessionOrder')
      }
      if (sessionId === '__proto__' || sessionId === 'constructor' || sessionId === 'prototype') {
        return invalid('invalid session id in sessionOrder')
      }
      if (orderedSessions.has(sessionId)) continue
      orderedSessions.add(sessionId)
      order.push(sessionId)
      orderedTotal += 1
      if (orderedTotal > MAX_ASSIGNMENTS) {
        return invalid(`too many ordered sessions (max ${MAX_ASSIGNMENTS})`)
      }
    }
    if (order.length > 0) sessionOrder[containerId] = order
  }

  const pinnedGroupIds = []
  if (raw.pinnedGroupIds !== undefined && raw.pinnedGroupIds !== null) {
    if (!Array.isArray(raw.pinnedGroupIds)) return invalid('pinnedGroupIds must be an array')
    const seenPins = new Set()
    for (const groupId of raw.pinnedGroupIds) {
      if (typeof groupId !== 'string') return invalid('invalid pinned group id')
      // Prune old ids instead of rejecting a state whose group was removed.
      if (!ids.has(groupId) || seenPins.has(groupId)) continue
      seenPins.add(groupId)
      pinnedGroupIds.push(groupId)
    }
  }

  const revision = Number.isInteger(raw.revision) && raw.revision >= 0 ? raw.revision : 0
  const updatedAt = Number.isFinite(raw.updatedAt) ? raw.updatedAt : 0
  return {
    ok: true,
    state: { version: STATE_VERSION, revision, groups, assignments, pinnedGroupIds, sessionOrder, updatedAt },
  }
}

/** Build a stable forest from a flat group list; pinned groups lead their siblings. */
export function buildForest(groups, pinnedGroupIds = []) {
  const nodes = new Map(groups.map(group => [group.id, { group, children: [] }]))
  const roots = []
  for (const group of groups) {
    const node = nodes.get(group.id)
    const parent = group.parentId === null ? undefined : nodes.get(group.parentId)
    if (parent === undefined) roots.push(node)
    else parent.children.push(node)
  }
  const pinRank = new Map(pinnedGroupIds.map((id, index) => [id, index]))
  const compare = (left, right) => {
    const leftPin = pinRank.get(left.group.id)
    const rightPin = pinRank.get(right.group.id)
    if (leftPin !== undefined || rightPin !== undefined) {
      if (leftPin === undefined) return 1
      if (rightPin === undefined) return -1
      if (leftPin !== rightPin) return leftPin - rightPin
    }
    return left.group.order - right.group.order
      || left.group.name.localeCompare(right.group.name, 'zh')
      || left.group.id.localeCompare(right.group.id)
  }
  roots.sort(compare)
  for (const node of nodes.values()) node.children.sort(compare)
  return roots
}

/** Keep only assignments pointing at a live group and a live session. */
export function pruneAssignments(assignments, groupIds, sessionIds) {
  const out = {}
  const groups = new Set(groupIds)
  const sessions = new Set(sessionIds)
  for (const [sessionId, groupId] of Object.entries(assignments)) {
    if (groups.has(groupId) && sessions.has(sessionId)) out[sessionId] = groupId
  }
  return out
}

/** Count assigned sessions per group, including descendants. */
export function groupCounts(roots, assignments, sessionIds) {
  const direct = new Map()
  for (const sessionId of sessionIds) {
    const groupId = assignments[sessionId]
    if (groupId === undefined) continue
    direct.set(groupId, (direct.get(groupId) ?? 0) + 1)
  }
  const counts = new Map()
  const walk = (node) => {
    let total = direct.get(node.group.id) ?? 0
    for (const child of node.children) total += walk(child)
    counts.set(node.group.id, total)
    return total
  }
  for (const root of roots) walk(root)
  return counts
}

/**
 * Split a search box value into lower-cased, de-duplicated keywords. Whitespace
 * (ASCII and full-width) separates keywords; at most MAX_SEARCH_TOKENS are used.
 */
export function parseSearchTokens(query) {
  if (typeof query !== 'string') return []
  const tokens = []
  for (const part of query.toLocaleLowerCase().split(/[\s\u3000]+/)) {
    const token = part.trim()
    if (token === '' || tokens.includes(token)) continue
    tokens.push(token)
    if (tokens.length >= MAX_SEARCH_TOKENS) break
  }
  return tokens
}

/**
 * Return a copy of `list` with `movedId` placed before or after `targetId`.
 * The moved id is removed from its old position first. `null` means the target
 * is missing or is the moved id itself.
 */
export function insertRelative(list, movedId, targetId, place) {
  if (movedId === targetId) return null
  const next = list.filter(id => id !== movedId)
  const at = next.indexOf(targetId)
  if (at < 0) return null
  next.splice(place === 'before' ? at : at + 1, 0, movedId)
  return next
}

/**
 * Apply a new sibling order to groups and re-parent `draggedId` when given.
 * `orderedIds` lists every sibling under the destination parent in its new
 * order; groups not in the list keep their order value.
 */
export function applyGroupOrder(groups, draggedId, targetParentId, orderedIds) {
  const known = new Set(groups.map(group => group.id))
  if (!orderedIds.includes(draggedId)) return null
  for (const id of orderedIds) if (!known.has(id)) return null
  if (targetParentId !== null && !known.has(targetParentId)) return null
  const index = new Map(orderedIds.map((id, position) => [id, position]))
  return groups.map(group => {
    if (group.id === draggedId) {
      return { ...group, parentId: targetParentId, order: index.get(group.id) ?? group.order }
    }
    if (index.has(group.id)) return { ...group, order: index.get(group.id) }
    return group
  })
}

/** Remove a session from every container's manual order (after a move). */
export function withoutSessionFromOrder(orderMap, sessionId) {
  const out = {}
  for (const [containerId, list] of Object.entries(orderMap ?? {})) {
    const next = list.filter(id => id !== sessionId)
    if (next.length > 0) out[containerId] = next
  }
  return out
}

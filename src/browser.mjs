/**
 * Inline session browser for the group mode.
 *
 * Registered into `sidebar.workspaces` only while the group mode is active. It
 * keeps the official workspace rows, uses the official shared context menus for
 * every native action (pin, rename, fork, copy id, open in app, archive), and
 * adds the group tree between workspaces and sessions.
 */

// The official session list advertises dragged rows with this type so the
// reference plugin can drop a session into a composer and the right sidebar
// can open it. Keep our rows compatible even though reordering uses dragRef.
const SESSION_DRAG_TYPE = 'application/x-dsh-session'

function workspaceSessionMap(wsSnap) {
  const map = new Map()
  for (const workspace of wsSnap.items ?? []) {
    for (const sessionId of workspace.sessionIds) map.set(sessionId, workspace.workspaceId)
  }
  return map
}

function normalizeSessionOrder(order, wsSnap) {
  const current = order && typeof order === 'object' ? order : {}
  if (!Array.isArray(current[LOOSE_ID])) return current
  return splitLooseOrder(current, workspaceSessionMap(wsSnap))
}

function makeBrowser(ctx, bridge, attention) {
  return function SessionGroupsBrowserSlot(props) {
    const tt = translator(props.t)
    return h(BrowserBoundary, {
      fallback: h('div', { className: 'dsz-empty' }, tt('toast.actionFailed')),
    }, h(SessionGroupsBrowser, { ...props, ctx, bridge, attention }))
  }
}

class BrowserBoundary extends React.Component {
  constructor(props) {
    super(props)
    this.state = { failed: false }
  }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  componentDidCatch(error) {
    console.warn('[session-zones] inline browser error:', error)
  }

  render() {
    if (this.state.failed) return this.props.fallback
    return this.props.children
  }
}

function SessionGroupsBrowser({
  ctx,
  bridge,
  attention,
  wide,
  expandSidebar,
  useSectionScroller,
  renderFactorySlot,
  useSessionStatus,
  t,
  ...standardProps
}) {
  const tt = useMemo(() => translator(t), [t])
  const ttRef = useRef(tt)
  ttRef.current = tt
  const scroller = typeof useSectionScroller === 'function' ? useSectionScroller() : null
  const seatRevision = useSeatRevision(ctx)
  const statuses = useStandardStatus(useSessionStatus)
  const seatProps = { ...standardProps, useSessionStatus, renderFactorySlot }

  const [state, setState] = useState(() => loadCache() ?? emptyState())
  const stateRef = useRef(state)
  const revisionRef = useRef(state.revision ?? 0)
  const wsSnapRef = useRef({ items: [] })
  const hostReadyRef = useRef(false)
  const [sync, setSync] = useState('loading')
  const [loaded, setLoaded] = useState(false)
  const [query, setQuery] = useState('')
  const [contentHits, setContentHits] = useState(() => new Map())
  const [searching, setSearching] = useState(false)
  const [view, setView] = useState(() => loadView())
  const viewRef = useRef(view)
  const [dialog, setDialog] = useState(null)
  const [menu, setMenu] = useState(null)
  const [toast, setToast] = useState(null)
  const attentionState = useSyncExternalStore(attention.subscribe, attention.getSnapshot)
  const [hoverCard, setHoverCard] = useState(null)
  const [dropMark, setDropMark] = useState(null)
  const [dragInfo, setDragInfo] = useState(null)
  const [pressed, setPressed] = useState(null)
  const dragRef = useRef(null)
  const dragPreviewRef = useRef(null)
  const searchSeq = useRef(0)
  const looseOrderMigratedRef = useRef(false)
  const hoverTimer = useRef(0)
  const toastTimer = useRef(0)
  const timerRef = useRef(0)
  const pendingRef = useRef(null)
  const retryRef = useRef(0)
  const inFlightRef = useRef(false)
  const fileRef = useRef(null)
  const searchRef = useRef(null)
  const aliveRef = useRef(true)
  const startupLayoutRef = useRef(false)
  const previousPinnedSessionsRef = useRef(null)

  const showToast = useCallback((text) => {
    setToast(text)
    clearTimeout(toastTimer.current)
    toastTimer.current = setTimeout(() => setToast(null), 2600)
  }, [])

  const applyState = useCallback((raw) => {
    const checked = validateState(raw)
    if (!checked.ok) return false
    stateRef.current = checked.state
    revisionRef.current = checked.state.revision
    setState(checked.state)
    saveCache(checked.state)
    return true
  }, [])

  const push = useCallback(async () => {
    if (!aliveRef.current || inFlightRef.current) return
    const next = pendingRef.current
    if (!next) return
    pendingRef.current = null
    inFlightRef.current = true
    setSync('saving')
    let retry = false
    try {
      const response = await fetch(ROUTE, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          baseRevision: revisionRef.current,
          state: {
            version: STATE_VERSION,
            groups: next.groups,
            assignments: next.assignments,
            // Pinned groups are part of the state; omitting them here made the
            // Host validate the payload as "no pins" and echo that back, wiping
            // every pin after the next save.
            pinnedGroupIds: next.pinnedGroupIds ?? [],
            hiddenGroupIds: next.hiddenGroupIds ?? [],
            sessionOrder: normalizeSessionOrder(next.sessionOrder, wsSnapRef.current),
          },
        }),
      })
      if (response.status === 409) {
        const current = await response.json()
        applyState(current)
        retryRef.current = 0
        setSync('idle')
        showToast(ttRef.current('toast.conflict'))
      } else if (!response.ok) {
        throw new Error('HTTP ' + response.status)
      } else {
        const current = await response.json()
        applyState(current)
        retryRef.current = 0
        setSync('idle')
      }
    } catch {
      setSync('error')
      pendingRef.current = next
      retryRef.current += 1
      retry = retryRef.current <= 2
    } finally {
      inFlightRef.current = false
      if (retry) timerRef.current = setTimeout(() => { void push() }, 1500)
      else if (pendingRef.current) timerRef.current = setTimeout(() => { void push() }, 60)
    }
  }, [applyState, showToast])

  const queueSync = useCallback((next) => {
    retryRef.current = 0
    pendingRef.current = next
    clearTimeout(timerRef.current)
    timerRef.current = setTimeout(() => { void push() }, 350)
  }, [push])

  const commit = useCallback((mutator) => {
    if (!hostReadyRef.current) {
      showToast(ttRef.current('toast.notReady'))
      return false
    }
    const previous = stateRef.current
    const draft = {
      ...previous,
      groups: previous.groups.map(group => ({ ...group })),
      assignments: { ...previous.assignments },
      pinnedGroupIds: [...(previous.pinnedGroupIds ?? [])],
      hiddenGroupIds: [...(previous.hiddenGroupIds ?? [])],
      sessionOrder: { ...normalizeSessionOrder(previous.sessionOrder, wsSnapRef.current) },
    }
    const checked = validateState(mutator(draft))
    if (!checked.ok) {
      showToast(ttRef.current('toast.actionFailed'))
      return false
    }
    stateRef.current = checked.state
    setState(checked.state)
    saveCache(checked.state)
    queueSync(checked.state)
    return true
  }, [queueSync, showToast])

  const updateView = useCallback((patch) => {
    const next = { ...viewRef.current, ...patch }
    viewRef.current = next
    setView(next)
    saveView(next)
  }, [])

  const subscribeWorkspaces = useCallback(listener => ctx.workspaces.list.subscribe(listener), [ctx])
  const getWorkspaces = useCallback(() => ctx.workspaces.list.getSnapshot(), [ctx])
  const subscribeSessions = useCallback(listener => ctx.sessions.list.subscribe(listener), [ctx])
  const getSessions = useCallback(() => ctx.sessions.list.getSnapshot(), [ctx])
  const wsSnap = useSyncExternalStore(subscribeWorkspaces, getWorkspaces)
  const sessSnap = useSyncExternalStore(subscribeSessions, getSessions)
  wsSnapRef.current = wsSnap

  useEffect(() => {
    let alive = true
    fetch(ROUTE, { headers: { accept: 'application/json' } })
      .then(response => {
        if (!response.ok) throw new Error('HTTP ' + response.status)
        return response.json()
      })
      .then(current => {
        if (!alive) return
        const hostVersion = current && typeof current === 'object' ? current.version : undefined
        const accepted = applyState(current)
        if (!accepted) {
          hostReadyRef.current = false
          setSync('error')
        } else if (hostVersion !== undefined && hostVersion !== STATE_VERSION) {
          // The browser half is newer than the running Host half. Show the
          // migrated state from GET but do not let the new client write a v2
          // payload to an old Host (which would reject it or, worse, lose new
          // fields). After Desktop restarts, a refresh completes the upgrade.
          hostReadyRef.current = false
          setSync('stale')
        } else {
          hostReadyRef.current = true
          setSync('idle')
        }
        setLoaded(true)
      })
      .catch(() => {
        if (!alive) return
        hostReadyRef.current = false
        setSync('error')
        setLoaded(true)
      })
    return () => { alive = false }
  }, [applyState])

  useEffect(() => {
    aliveRef.current = true
    bridge.active = true
    return () => {
      aliveRef.current = false
      bridge.active = false
      bridge.state = null
      bridge.move = null
      bridge.openMove = null
      bridge.newGroup = null
      bridge.newSession = null
      clearTimeout(timerRef.current)
      clearTimeout(toastTimer.current)
      clearTimeout(hoverTimer.current)
      pendingRef.current = null
      try { dragPreviewRef.current?.remove() } catch { /* ignore */ }
      dragPreviewRef.current = null
    }
  }, [bridge])

  useEffect(() => {
    const onKey = (event) => {
      if (event.key !== 'Escape') return
      if (dialog !== null) setDialog(null)
      else if (menu !== null) setMenu(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [dialog, menu])

  useEffect(() => {
    const onUp = () => setPressed(null)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onUp)
    return () => {
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onUp)
    }
  }, [])

  useEffect(() => {
    const tokens = parseSearchTokens(query)
    if (tokens.length === 0 || typeof ctx.sessions?.search !== 'function') {
      searchSeq.current += 1
      setContentHits(new Map())
      setSearching(false)
      return
    }
    const controller = new AbortController()
    const seq = ++searchSeq.current
    setSearching(true)
    const timer = setTimeout(() => {
      Promise.all(tokens.map(token => ctx.sessions.search(token, controller.signal)
        .then((result) => {
          const items = result && result.ok === true ? result.value?.items : null
          return [token, Array.isArray(items) ? items : []]
        })
        .catch(() => [token, []])))
        .then((pairs) => {
          if (controller.signal.aborted || seq !== searchSeq.current) return
          const map = new Map()
          for (const [token, items] of pairs) {
            const ids = new Set()
            const snippets = new Map()
            for (const item of items) {
              if (!item || typeof item.sessionId !== 'string') continue
              ids.add(item.sessionId)
              if (typeof item.snippet === 'string' && item.snippet !== '' && !snippets.has(item.sessionId)) {
                snippets.set(item.sessionId, item.snippet)
              }
            }
            map.set(token, { ids, snippets })
          }
          setContentHits(map)
          setSearching(false)
        })
    }, 250)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [query, ctx])

  const catalog = useMemo(() => buildCatalog(wsSnap, sessSnap), [wsSnap, sessSnap])
  const pinnedGroupIds = state.pinnedGroupIds ?? []
  const forest = useMemo(() => buildForest(state.groups, pinnedGroupIds), [state.groups, pinnedGroupIds])
  const groupIds = useMemo(() => new Set(state.groups.map(group => group.id)), [state.groups])
  const workspaceOf = useMemo(() => workspaceSessionMap(wsSnap), [wsSnap])
  const hiddenGroupIds = state.hiddenGroupIds ?? []
  const hiddenBranchIds = useMemo(() => {
    const hidden = new Set(hiddenGroupIds)
    for (const rootId of hiddenGroupIds) {
      for (const id of descendantIds(state.groups, rootId)) hidden.add(id)
    }
    return hidden
  }, [state.groups, hiddenGroupIds])
  const hiddenSessionIds = useMemo(() => {
    if (view.showHidden) return new Set()
    const hidden = new Set()
    for (const [sessionId, groupId] of Object.entries(state.assignments)) {
      if (hiddenBranchIds.has(groupId)) hidden.add(sessionId)
    }
    return hidden
  }, [view.showHidden, state.assignments, hiddenBranchIds])

  // One global zone tree; unassigned sessions stay in one temporary area per
  // workspace, matching the layout users had before the global-tree release.
  const activeRows = useMemo(() => catalog.filter(row => !row.archived), [catalog])
  const sessionOrder = useMemo(
    () => normalizeSessionOrder(state.sessionOrder ?? {}, wsSnap),
    [state.sessionOrder, wsSnap],
  )
  const byGroup = useMemo(() => {
    const map = new Map()
    const loose = new Map()
    for (const row of activeRows) {
      const groupId = state.assignments[row.id]
      if (groupId !== undefined && groupIds.has(groupId)) {
        const list = map.get(groupId) ?? []
        list.push(row)
        map.set(groupId, list)
      } else {
        const key = row.workspaceId === undefined || row.workspaceId === null
          ? LOOSE_ID
          : looseContainerId(row.workspaceId)
        const list = loose.get(key) ?? []
        list.push(row)
        loose.set(key, list)
      }
    }
    for (const [groupId, list] of map) sortRows(list, orderIndex(sessionOrder[groupId]))
    for (const [key, list] of loose) sortRows(list, orderIndex(sessionOrder[key]))
    return { map, loose }
  }, [activeRows, state.assignments, groupIds, sessionOrder])
  const countRows = useMemo(
    () => view.showHidden ? activeRows : activeRows.filter(row => !hiddenSessionIds.has(row.id)),
    [activeRows, hiddenSessionIds, view.showHidden],
  )
  const counts = useMemo(
    () => groupCounts(forest, state.assignments, countRows.map(row => row.id)),
    [forest, state.assignments, countRows],
  )
  const archivedRows = useMemo(() => sortRows(catalog.filter(row => row.archived)), [catalog])
  const leadingSeats = useMemo(() => readSeats(ctx, 'sidebar.session.row.leading'), [ctx, seatRevision])
  const trailingSeats = useMemo(() => readSeats(ctx, 'sidebar.session.row.trailing'), [ctx, seatRevision])
  const rowActionSeats = useMemo(() => readSeats(ctx, 'sidebar.workspaces.session.row.action'), [ctx, seatRevision])
  const hoverSeats = useMemo(() => readSeats(ctx, 'sidebar.session.row.hover'), [ctx, seatRevision])
  const searchTokens = useMemo(() => parseSearchTokens(query), [query])
  const tempLabel = tt('panel.temp')
  const tempBuckets = useMemo(() => {
    const buckets = (wsSnap.items ?? []).map(workspace => {
      const key = looseContainerId(workspace.workspaceId)
      return {
        key,
        workspaceId: workspace.workspaceId,
        title: workspace.title,
        path: workspace.path,
        rows: byGroup.loose.get(key) ?? [],
      }
    })
    const unknown = byGroup.loose.get(LOOSE_ID)
    if (unknown && unknown.length > 0) {
      buckets.push({ key: LOOSE_ID, workspaceId: null, title: '', path: '', rows: unknown })
    }
    return buckets
  }, [wsSnap.items, byGroup])
  const tempLabelFor = useCallback(bucket => bucket.workspaceId === null
    ? tempLabel
    : tt('panel.tempWorkspace', { name: bucket.title }), [tempLabel, tt])
  const groupNameMatches = useCallback((name) => {
    if (searchTokens.length === 0) return false
    const lower = String(name).toLocaleLowerCase()
    return searchTokens.every(token => lower.includes(token))
  }, [searchTokens])
  const forcedGroupIds = useMemo(() => {
    if (searchTokens.length === 0) return new Set()
    const children = new Map()
    for (const group of state.groups) {
      const list = children.get(group.parentId) ?? []
      list.push(group)
      children.set(group.parentId, list)
    }
    const out = new Set()
    const mark = (group) => {
      out.add(group.id)
      for (const child of children.get(group.id) ?? []) mark(child)
    }
    for (const group of state.groups) if (groupNameMatches(group.name)) mark(group)
    return out
  }, [state.groups, searchTokens, groupNameMatches])
  const forcedTempKeys = useMemo(() => {
    const out = new Set()
    if (searchTokens.length === 0) return out
    for (const bucket of tempBuckets) {
      if (groupNameMatches(tempLabelFor(bucket))) out.add(bucket.key)
    }
    return out
  }, [tempBuckets, searchTokens, groupNameMatches, tempLabelFor])
  const containerKeyOf = useCallback((sessionId) => {
    const assigned = state.assignments[sessionId]
    if (assigned !== undefined && groupIds.has(assigned)) return assigned
    const workspaceId = workspaceOf.get(sessionId)
    return workspaceId === undefined ? LOOSE_ID : looseContainerId(workspaceId)
  }, [state.assignments, groupIds, workspaceOf])
  const rowsOfContainer = useCallback(
    containerKey => byGroup.map.get(containerKey) ?? byGroup.loose.get(containerKey) ?? [],
    [byGroup],
  )
  const matches = useCallback((row) => {
    if (searchTokens.length === 0) return true
    const title = row.title.toLocaleLowerCase()
    const id = row.id.toLocaleLowerCase()
    return searchTokens.every(token => title.includes(token)
      || id.includes(token)
      || (contentHits.get(token)?.ids.has(row.id) ?? false))
  }, [searchTokens, contentHits])
  const rowVisible = useCallback((row) => {
    if (searchTokens.length === 0) return true
    const container = containerKeyOf(row.id)
    const forced = forcedTempKeys.has(container) || forcedGroupIds.has(container)
    return forced || matches(row)
  }, [searchTokens, containerKeyOf, forcedTempKeys, forcedGroupIds, matches])
  const snippets = useMemo(() => {
    if (searchTokens.length === 0) return new Map()
    const map = new Map()
    for (const row of activeRows) {
      const title = row.title.toLocaleLowerCase()
      const id = row.id.toLocaleLowerCase()
      const parts = []
      for (const token of searchTokens) {
        if (title.includes(token) || id.includes(token)) continue
        const hit = contentHits.get(token)?.snippets.get(row.id)
        if (hit) parts.push(hit)
      }
      if (parts.length > 0) map.set(row.id, [...new Set(parts)].join(' … ').slice(0, 120))
    }
    return map
  }, [searchTokens, contentHits, activeRows])
  const matchCount = useMemo(() => {
    if (searchTokens.length === 0) return 0
    const searchable = view.showHidden ? catalog : catalog.filter(row => !hiddenSessionIds.has(row.id))
    const rows = view.showArchived ? searchable : searchable.filter(row => !row.archived)
    return rows.filter(row => row.archived ? matches(row) : rowVisible(row)).length
  }, [catalog, hiddenSessionIds, view.showArchived, view.showHidden, searchTokens, matches, rowVisible])
  const currentWorkspaceId = useMemo(() => {
    const currentRow = catalog.find(row => row.current)
    const workspaceId = currentRow ? workspaceOf.get(currentRow.id) : undefined
    return workspaceId ?? wsSnap.items?.[0]?.workspaceId
  }, [catalog, workspaceOf, wsSnap.items])

  // Pinning a Session also pins every folder that contains it. Native pinning
  // is handled by the shared context menu, so observe the Host pin set rather
  // than wrapping that action.
  useEffect(() => {
    if (!loaded) return
    const current = new Set(wsSnap.pinnedSessionIds ?? [])
    const previous = previousPinnedSessionsRef.current
    if (previous === null && state.groups.length === 0) return
    const newlyPinned = previous === null ? [...current] : [...current].filter(id => !previous.has(id))
    previousPinnedSessionsRef.current = current
    if (newlyPinned.length === 0) return
    const byId = new Map(stateRef.current.groups.map(group => [group.id, group]))
    const chain = new Set()
    for (const sessionId of newlyPinned) {
      const groupId = stateRef.current.assignments[sessionId]
      let cursor = groupId === undefined ? undefined : byId.get(groupId)
      while (cursor !== undefined) {
        chain.add(cursor.id)
        cursor = cursor.parentId === null ? undefined : byId.get(cursor.parentId)
      }
    }
    const existing = new Set(stateRef.current.pinnedGroupIds ?? [])
    const additions = [...chain].filter(id => !existing.has(id))
    if (additions.length === 0) return
    commit(value => ({
      ...value,
      pinnedGroupIds: [...additions, ...(value.pinnedGroupIds ?? [])],
    }))
  }, [loaded, wsSnap.pinnedSessionIds, state.groups, state.assignments, commit])

  // Startup layout: every zone starts folded; each workspace's temporary area
  // starts open so existing sessions are immediately visible.
  useEffect(() => {
    if (startupLayoutRef.current) return
    if (!loaded && state.groups.length === 0) return
    startupLayoutRef.current = true
    const collapsed = {}
    for (const group of state.groups) collapsed[group.id] = true
    for (const workspace of wsSnap.items ?? []) collapsed[looseContainerId(workspace.workspaceId)] = false
    collapsed[LOOSE_ID] = false
    collapsed.__archived__ = true
    updateView({ collapsed })
  }, [loaded, state.groups, wsSnap.items, updateView])

  // A new completion may have arrived while the user was in another session or
  // another window. Open only the branches that contain those sessions, once
  // per completion batch. The controller keeps the batch until this mounted
  // tree consumes it, so simultaneous completions in different branches cannot
  // overwrite one another's reveal request.
  useEffect(() => {
    if (!loaded) return
    const archived = new Set(wsSnap.archivedSessionIds ?? [])
    const canRevealNow = (sessionId) => {
      if (archived.has(sessionId) || workspaceOf.has(sessionId)) return true
      const current = stateRef.current
      const assigned = current.assignments[sessionId]
      if (assigned !== undefined && current.groups.some(group => group.id === assigned)) return true
      // An unassigned Session's temporary-area key needs its workspace id.
      // Wait for the workspace list rather than consuming the request as the
      // legacy fallback bucket when that list simply has not arrived yet.
      return (wsSnap.items?.length ?? 0) > 0
    }
    const sessionIds = attention.takeRevealSessions(canRevealNow)
    if (sessionIds.length === 0) return
    const collapsed = { ...viewRef.current.collapsed }
    let changed = false
    for (const sessionId of sessionIds) {
      if (archived.has(sessionId)) continue
      const keys = revealKeysForSession(sessionId, stateRef.current, workspaceOf.get(sessionId))
      for (const key of keys) {
        if (collapsed[key] === false) continue
        collapsed[key] = false
        changed = true
      }
    }
    if (changed) updateView({ collapsed })
  }, [attentionState.revealSeq, loaded, workspaceOf, wsSnap.archivedSessionIds, attention, updateView])

  // v1 stored one Loose order for all workspaces. Split it once into
  // per-workspace orders after the workspace membership is known; this is a
  // normal save (and therefore automatically backed up by the Host).
  useEffect(() => {
    if (!loaded || !hostReadyRef.current || looseOrderMigratedRef.current) return
    if (!Array.isArray(stateRef.current.sessionOrder?.[LOOSE_ID])) return
    if (!(wsSnap.items?.length > 0)) return
    looseOrderMigratedRef.current = true
    commit(current => {
      if (!Array.isArray(current.sessionOrder?.[LOOSE_ID])) return current
      return { ...current, sessionOrder: normalizeSessionOrder(current.sessionOrder, wsSnap) }
    })
  }, [loaded, wsSnap, commit])

  function toggleViewKey(key) {
    const collapsed = { ...viewRef.current.collapsed }
    if (collapsed[key]) delete collapsed[key]
    else collapsed[key] = true
    updateView({ collapsed })
  }

  function toggleGroupCollapsed(groupId) {
    const collapsed = { ...viewRef.current.collapsed }
    collapsed[groupId] = collapsed[groupId] === false
    updateView({ collapsed })
  }

  function moveSession(sessionId, groupId) {
    commit(current => {
      const assignments = { ...current.assignments }
      if (groupId === null || groupId === undefined) delete assignments[sessionId]
      else assignments[sessionId] = groupId
      return {
        ...current,
        assignments,
        sessionOrder: withoutSessionFromOrder(current.sessionOrder, sessionId),
      }
    })
  }

  function createGroup(name, parentId) {
    const siblings = stateRef.current.groups.filter(group => group.parentId === parentId)
    const order = siblings.length === 0 ? 0 : Math.max(...siblings.map(group => group.order)) + 1
    const id = 'g-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 7)
    const ok = commit(current => ({
      ...current,
      groups: [...current.groups, { id, name, parentId, order }],
    }))
    if (ok && parentId !== null) {
      const collapsed = { ...viewRef.current.collapsed }
      delete collapsed[parentId]
      updateView({ collapsed })
    }
    return ok
  }

  function renameGroup(groupId, name) {
    commit(current => ({
      ...current,
      groups: current.groups.map(group => group.id === groupId ? { ...group, name } : group),
    }))
  }

  function toggleGroupPin(groupId) {
    commit(current => {
      const pins = current.pinnedGroupIds ?? []
      return {
        ...current,
        pinnedGroupIds: pins.includes(groupId)
          ? pins.filter(id => id !== groupId)
          : [groupId, ...pins],
      }
    })
  }

  function hideGroup(groupId) {
    commit(current => {
      const hidden = current.hiddenGroupIds ?? []
      if (hidden.includes(groupId)) return current
      return { ...current, hiddenGroupIds: [...hidden, groupId] }
    })
  }

  function unhideGroup(groupId) {
    const byId = new Map(stateRef.current.groups.map(group => [group.id, group]))
    const hidden = new Set(stateRef.current.hiddenGroupIds ?? [])
    const seen = new Set()
    let cursor = byId.get(groupId)
    // Revealing a child inside a hidden parent must also clear the parent's
    // hidden flag, otherwise the branch would stay hidden.
    while (cursor !== undefined && !seen.has(cursor.id)) {
      seen.add(cursor.id)
      hidden.delete(cursor.id)
      cursor = cursor.parentId === null ? undefined : byId.get(cursor.parentId)
    }
    commit(current => ({
      ...current,
      hiddenGroupIds: (current.hiddenGroupIds ?? []).filter(id => hidden.has(id)),
    }))
  }

  function deleteGroup(groupId) {
    const group = stateRef.current.groups.find(candidate => candidate.id === groupId)
    if (!group) return false
    const removed = new Set([groupId, ...descendantIds(stateRef.current.groups, groupId)])
    return commit(current => {
      const removedSessions = new Set(Object.entries(current.assignments)
        .filter(([, assigned]) => removed.has(assigned))
        .map(([sessionId]) => sessionId))
      const assignments = {}
      for (const [sessionId, assigned] of Object.entries(current.assignments)) {
        if (!removed.has(assigned)) assignments[sessionId] = assigned
      }
      const sessionOrder = {}
      for (const [containerId, list] of Object.entries(current.sessionOrder ?? {})) {
        if (removed.has(containerId)) continue
        const next = list.filter(sessionId => !removedSessions.has(sessionId))
        if (next.length > 0) sessionOrder[containerId] = next
      }
      return {
        ...current,
        groups: current.groups
          .filter(candidate => !removed.has(candidate.id)),
        assignments,
        pinnedGroupIds: (current.pinnedGroupIds ?? []).filter(id => !removed.has(id)),
        hiddenGroupIds: (current.hiddenGroupIds ?? []).filter(id => !removed.has(id)),
        sessionOrder,
      }
    })
  }

  function deletePlanFor(groupId) {
    const current = stateRef.current
    const group = current.groups.find(candidate => candidate.id === groupId)
    if (!group) return null
    const removed = new Set([groupId, ...descendantIds(current.groups, groupId)])
    const sessionIds = []
    for (const [sessionId, assigned] of Object.entries(current.assignments)) {
      if (removed.has(assigned)) sessionIds.push(sessionId)
    }
    const byId = new Map(catalog.map(row => [row.id, row]))
    const rows = sessionIds.map(sessionId => byId.get(sessionId)).filter(Boolean)
    const active = rows.filter(row => !row.archived && (statusOf(row).running || statusOf(row).pending))
    return { group, removed, sessionIds, rows, active }
  }

  async function archiveAndDeleteGroup(groupId, stopActivity) {
    const plan = deletePlanFor(groupId)
    if (!plan) return tt('toast.actionFailed')
    if (typeof ctx.workspaces.archiveSession !== 'function') return tt('toast.archiveFailed')
    for (const row of plan.rows) {
      if (row.archived) continue
      try {
        if (stopActivity) await ctx.workspaces.archiveSession(row.id, { stopActivity: true })
        else await ctx.workspaces.archiveSession(row.id)
      } catch (error) {
        console.warn('[session-zones] cannot archive a session before deleting its folder:', error)
        if (!stopActivity && error?.rpcError?.code === 'workspace/session-active') {
          setDialog({ type: 'deleteGroup', groupId, requireStop: true })
        }
        return tt('toast.archiveFailed')
      }
    }
    if (!deleteGroup(groupId)) return tt('toast.actionFailed')
    setDialog(null)
    showToast(tt('toast.deleteDone', { n: plan.sessionIds.length }))
    return ''
  }

  async function createSession(workspaceId, groupId) {
    try {
      const sessionId = await ctx.uiWorkspace.connectWorkspace(workspaceId)
      commit(current => {
        const assignments = { ...current.assignments }
        if (groupId === null || groupId === undefined) delete assignments[sessionId]
        else assignments[sessionId] = groupId
        return { ...current, assignments }
      })
      ctx.uiWorkspace.openSession(sessionId)
    } catch {
      showToast(tt('toast.openFailed'))
    }
  }

  async function addWorkspace() {
    try {
      const path = await ctx.uiWorkspace.pickDirectory()
      if (!path) return
      await ctx.workspaces.create({ path })
    } catch {
      showToast(tt('toast.actionFailed'))
    }
  }

  function requestNewSession(groupId) {
    const workspaces = wsSnap.items ?? []
    if (workspaces.length === 0) {
      showToast(tt('toast.noWorkspace'))
      return
    }
    if (workspaces.length === 1) {
      void createSession(workspaces[0].workspaceId, groupId)
      return
    }
    setDialog({ type: 'pickWorkspace', groupId })
  }

  function orderedWorkspaces() {
    const workspaces = wsSnap.items ?? []
    if (currentWorkspaceId === undefined) return workspaces
    return [
      ...workspaces.filter(workspace => workspace.workspaceId === currentWorkspaceId),
      ...workspaces.filter(workspace => workspace.workspaceId !== currentWorkspaceId),
    ]
  }

  function importPreview(data) {
    const assignments = data.assignments ?? {}
    const known = new Set(catalog.map(row => row.id))
    const unknown = Object.keys(assignments).filter(sessionId => !known.has(sessionId)).length
    const current = stateRef.current
    return tt('dialog.importText', {
      groups: (data.groups ?? []).length,
      assignments: Object.keys(assignments).length,
      unknown,
      currentGroups: current.groups.length,
      currentAssignments: Object.keys(current.assignments ?? {}).length,
    })
  }

  function exportState() {
    const now = new Date()
    const stamp = [
      now.getFullYear(),
      String(now.getMonth() + 1).padStart(2, '0'),
      String(now.getDate()).padStart(2, '0'),
      String(now.getHours()).padStart(2, '0'),
      String(now.getMinutes()).padStart(2, '0'),
    ].join('')
    const blob = new Blob([JSON.stringify({
      version: STATE_VERSION,
      exportedAt: now.toISOString(),
      groups: state.groups,
      assignments: state.assignments,
      pinnedGroupIds: state.pinnedGroupIds ?? [],
      hiddenGroupIds: state.hiddenGroupIds ?? [],
      sessionOrder: normalizeSessionOrder(state.sessionOrder, wsSnap),
    }, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = 'dsh-session-zones-' + stamp + '.json'
    document.body.appendChild(link)
    link.click()
    link.remove()
    URL.revokeObjectURL(url)
    showToast(tt('toast.exported'))
  }

  async function importFile(event) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    try {
      const raw = JSON.parse(await file.text())
      const checked = validateState(raw)
      if (!checked.ok) {
        showToast(tt('toast.invalidImport'))
        return
      }
      setDialog({ type: 'importConfirm', data: checked.state, fileName: file.name })
    } catch {
      showToast(tt('toast.invalidImport'))
    }
  }

  function collapseAll() {
    const collapsed = {}
    for (const group of state.groups) collapsed[group.id] = true
    for (const workspace of wsSnap.items ?? []) collapsed[looseContainerId(workspace.workspaceId)] = true
    collapsed[LOOSE_ID] = true
    collapsed.__archived__ = true
    updateView({ collapsed })
  }

  function expandAll() {
    const collapsed = {}
    for (const group of state.groups) collapsed[group.id] = false
    for (const workspace of wsSnap.items ?? []) collapsed[looseContainerId(workspace.workspaceId)] = false
    collapsed[LOOSE_ID] = false
    collapsed.__archived__ = false
    updateView({ collapsed })
  }

  function statusOf(row) {
    const status = statuses && typeof statuses.get === 'function' ? statuses.get(row.id) : undefined
    return {
      running: status?.running ?? row.running,
      pending: status?.pendingInteraction === true,
      unread: status?.completionUnread === true,
    }
  }

  function closeHoverCard() {
    clearTimeout(hoverTimer.current)
    setHoverCard(null)
  }

  /**
   * The official row parks a hover card after ~800ms; the same delay keeps the
   * grouped rows from flashing a card while the pointer travels down the tree.
   * The card is a plain fixed box placed beside the row.
   */
  function scheduleHoverCard(row, element) {
    if (menu !== null || dialog !== null || dragRef.current !== null) return
    clearTimeout(hoverTimer.current)
    hoverTimer.current = setTimeout(() => {
      let rect
      try { rect = element.getBoundingClientRect() } catch { return }
      if (!rect || rect.width === 0) return
      const width = 268
      let left = rect.right + 10
      if (left + width > window.innerWidth - 8) left = Math.max(8, rect.left - width - 10)
      const top = Math.max(8, Math.min(rect.top - 6, window.innerHeight - 240))
      const state = statusOf(row)
      setHoverCard({
        id: row.id,
        title: row.title,
        cwd: row.cwd ?? '',
        updatedAt: row.updatedAt,
        archived: row.archived === true,
        running: state.running,
        pending: state.pending,
        unread: state.unread,
        left,
        top,
        width,
      })
    }, 800)
  }

  function hoverStatusLabel(card) {
    if (card.archived) return tt('hover.archived')
    if (card.pending) return tt('hover.pending')
    if (card.running) return tt('hover.running')
    if (card.unread) return tt('hover.unread')
    return tt('hover.idle')
  }

  function sessionTarget(row) {
    return { kind: 'session', value: { sessionId: row.id, displayTitle: row.title } }
  }

  function workspaceTarget(workspace) {
    return {
      kind: 'workspace',
      value: {
        workspaceId: workspace.workspaceId,
        path: workspace.path,
        displayTitle: workspace.title,
      },
    }
  }

  function zoneTarget(group) {
    return {
      kind: 'dsh-session-zone',
      value: { groupId: group.id, displayTitle: group.name },
    }
  }

  function openMenu(target, event) {
    event.preventDefault()
    event.stopPropagation()
    closeHoverCard()
    try {
      ctx.contextMenus.open(target, { x: event.clientX, y: event.clientY })
    } catch (error) {
      console.warn('[session-zones] cannot open context menu:', error)
    }
  }

  function openMenuAt(target, element) {
    closeHoverCard()
    const rect = element.getBoundingClientRect()
    try {
      ctx.contextMenus.open(target, { x: rect.left, y: rect.bottom + 4 })
    } catch (error) {
      console.warn('[session-zones] cannot open context menu:', error)
    }
  }

  function menuButton(target, label) {
    if (typeof renderFactorySlot === 'function') {
      const node = renderFactorySlot('contextMenu.button', { target, label })
      if (node !== undefined && node !== null) {
        return h('span', { className: 'dsz-menu-slot', onClick: event => event.stopPropagation() }, node)
      }
    }
    return h(IconButton, {
      label,
      icon: h(IconMore, { size: 14 }),
      onClick: event => openMenuAt(target, event.currentTarget),
    })
  }

  function clearDrag() {
    clearDragPreview()
    dragRef.current = null
    setDragInfo(null)
    setDropMark(null)
    setPressed(null)
  }

  function clearDragPreview() {
    try { dragPreviewRef.current?.remove() } catch { /* ignore */ }
    dragPreviewRef.current = null
  }

  /**
   * Clone a row off-screen for the native drag image, matching the official
   * sidebar's opaque rounded preview instead of a hover snapshot.
   */
  function startDragPreview(event) {
    clearDragPreview()
    try {
      const row = event.currentTarget
      const rect = row.getBoundingClientRect()
      const style = getComputedStyle(row)
      const copy = row.cloneNode(true)
      copy.removeAttribute('data-dsz-zone-node')
      copy.tabIndex = -1
      for (const control of copy.querySelectorAll(
        'button, a[href], input, select, textarea, [tabindex], [contenteditable]',
      )) control.tabIndex = -1
      copy.style.color = style.color
      copy.style.paddingInlineStart = style.paddingInlineStart
      const image = document.createElement('div')
      image.className = 'dsz-drag-preview'
      image.inert = true
      image.setAttribute('aria-hidden', 'true')
      image.style.left = '-' + rect.width + 'px'
      image.style.width = rect.width + 'px'
      image.style.height = rect.height + 'px'
      image.style.font = style.font
      image.append(copy)
      document.body.append(image)
      dragPreviewRef.current = image
      event.dataTransfer.setDragImage(image, event.clientX - rect.left, event.clientY - rect.top)
    } catch {
      // A browser or test shim may reject a custom drag image; keep the native one.
      clearDragPreview()
    }
  }

  function startDrag(event, kind, id) {
    closeHoverCard()
    setPressed(null)
    dragRef.current = { kind, id }
    setDragInfo({ kind, id })
    setDropMark(null)
    try {
      if (kind === 'session') {
        // Official targets accept copy (reference in a composer, open in the
        // right sidebar); our own rows still accept the move used for reordering.
        event.dataTransfer.effectAllowed = 'copyMove'
        event.dataTransfer.setData(SESSION_DRAG_TYPE, id)
        event.dataTransfer.setData('text/plain', id)
        event.dataTransfer.setData('text/x-dsz-session', id)
      } else {
        event.dataTransfer.effectAllowed = 'move'
        event.dataTransfer.setData('text/x-dsz-zone', id)
      }
    } catch {
      // DataTransfer is best-effort; dragRef carries the authoritative payload.
    }
    startDragPreview(event)
  }

  function siblingIdsOf(parentId) {
    const nodes = parentId === null ? forest : (findZoneNode(forest, parentId)?.children ?? [])
    return nodes.map(node => node.group.id)
  }

  function dropOnZoneGroup(targetGroup, place) {
    const drag = dragRef.current
    if (!drag) return
    if (drag.kind === 'session') {
      if (place !== 'into') return
      moveSession(drag.id, targetGroup.id)
      clearDrag()
      return
    }
    if (drag.kind !== 'zone') return
    const draggedId = drag.id
    if (draggedId === targetGroup.id) {
      clearDrag()
      return
    }
    const groups = stateRef.current.groups
    const targetParentId = place === 'into' ? targetGroup.id : targetGroup.parentId
    if (wouldCycle(groups, draggedId, targetParentId)) {
      clearDrag()
      return
    }
    const siblings = siblingIdsOf(targetParentId)
    const orderedIds = place === 'into'
      ? [...siblings.filter(id => id !== draggedId), draggedId]
      : insertRelative(siblings, draggedId, targetGroup.id, place)
    if (orderedIds === null) {
      clearDrag()
      return
    }
    const ok = commit(current => {
      const next = applyGroupOrder(current.groups, draggedId, targetParentId, orderedIds)
      return next === null ? current : { ...current, groups: next }
    })
    if (ok && place === 'into') {
      const collapsed = { ...viewRef.current.collapsed }
      delete collapsed[targetGroup.id]
      updateView({ collapsed })
    }
    clearDrag()
  }

  function dropSessionOnSession(targetRow, place) {
    const drag = dragRef.current
    if (!drag || drag.kind !== 'session') return
    const draggedId = drag.id
    if (draggedId === targetRow.id) {
      clearDrag()
      return
    }
    const containerKey = containerKeyOf(targetRow.id)
    if (isLooseContainerId(containerKey)) {
      const draggedWorkspace = workspaceOf.get(draggedId)
      if (draggedWorkspace !== targetRow.workspaceId) {
        clearDrag()
        return
      }
    }
    const containerRows = rowsOfContainer(containerKey)
    const orderedIds = insertRelative(containerRows.map(row => row.id), draggedId, targetRow.id, place)
    if (orderedIds === null) {
      clearDrag()
      return
    }
    commit(current => {
      const assignments = { ...current.assignments }
      if (isLooseContainerId(containerKey)) delete assignments[draggedId]
      else assignments[draggedId] = containerKey
      const nextOrder = {}
      for (const [key, list] of Object.entries(current.sessionOrder ?? {})) {
        nextOrder[key] = key === containerKey ? orderedIds : list.filter(id => id !== draggedId)
      }
      if (nextOrder[containerKey] === undefined) nextOrder[containerKey] = orderedIds
      return { ...current, assignments, sessionOrder: nextOrder }
    })
    clearDrag()
  }

  function subtreeHasMatch(node, forced) {
    if (!view.showHidden && hiddenBranchIds.has(node.group.id)) return false
    if (forced) return true
    if (groupNameMatches(node.group.name)) return true
    const rows = byGroup.map.get(node.group.id) ?? []
    if (rows.some(matches)) return true
    return node.children.some(child => subtreeHasMatch(child, false))
  }

  function renderSession(row, depth) {
    const target = sessionTarget(row)
    const status = statusOf(row)
    const leading = row.archived
      ? null
      : (status.pending
        ? h('span', { className: 'dsz-dot is-pending' })
        : (status.running
          ? h('span', { className: 'dsz-dot is-running' })
          : (status.unread
            ? h('span', { className: 'dsz-dot is-done' })
            : (leadingSeats.length > 0
              ? h('span', { className: 'dsz-leading-seat' }, renderSeatList(leadingSeats, { sessionId: row.id }, seatProps))
              : h('span', { className: 'dsz-dot' })))))
    return h('div', {
      key: row.id,
      className: 'dsz-session'
        + (row.current ? ' is-current' : '')
        + (row.archived ? ' is-archived' : '')
        + (pressed?.kind === 'session' && pressed.id === row.id ? ' is-pressed' : '')
        + (dragInfo?.kind === 'session' && dragInfo.id === row.id ? ' is-dragging' : '')
        + (dropMark?.kind === 'into' && dropMark.id === row.id ? ' is-drop-into' : ''),
      style: { paddingLeft: (8 + depth * 14 + 18) + 'px' },
      role: 'treeitem',
      'aria-level': depth + 1,
      draggable: !row.archived && !row.blank,
      onMouseDown: (event) => {
        if (event.button !== 0) return
        if (event.target && event.target.closest && event.target.closest('button')) return
        setPressed({ kind: 'session', id: row.id })
      },
      onClick: () => {
        closeHoverCard()
        if (row.archived) {
          showToast(tt('toast.archivedNotOpenable'))
          return
        }
        try {
          ctx.uiWorkspace.openSession(row.id)
        } catch {
          showToast(tt('toast.openFailed'))
        }
      },
      onContextMenu: event => openMenu(target, event),
      onMouseEnter: event => scheduleHoverCard(row, event.currentTarget),
      onMouseLeave: closeHoverCard,
      // Do not stop propagation here: official document-level drag listeners
      // read the session payload as the event bubbles to them.
      onDragStart: row.archived || row.blank
        ? undefined
        : (event) => { startDrag(event, 'session', row.id) },
      onDragEnd: clearDrag,
      onDragOver: (event) => {
        const drag = dragRef.current
        if (!drag || drag.kind !== 'session' || drag.id === row.id || row.archived) return
        const container = containerKeyOf(row.id)
        if (isLooseContainerId(container) && workspaceOf.get(drag.id) !== row.workspaceId) return
        event.preventDefault()
        event.stopPropagation()
        try { event.dataTransfer.dropEffect = 'move' } catch { /* ignore */ }
        const rect = event.currentTarget.getBoundingClientRect()
        const place = event.clientY < rect.top + rect.height / 2 ? 'before' : 'after'
        setDropMark({
          kind: 'line',
          top: (place === 'before' ? rect.top : rect.bottom) - 1,
          left: rect.left + 6,
          width: Math.max(0, rect.width - 12),
        })
      },
      onDrop: (event) => {
        const drag = dragRef.current
        if (!drag || drag.kind !== 'session') return
        event.preventDefault()
        event.stopPropagation()
        const rect = event.currentTarget.getBoundingClientRect()
        const place = event.clientY < rect.top + rect.height / 2 ? 'before' : 'after'
        dropSessionOnSession(row, place)
      },
    },
      leading,
      h('span', { className: 'dsz-session-main' },
        h('span', { className: 'dsz-session-title' }, highlightText(row.title, searchTokens)),
        snippets.get(row.id)
          ? h('span', { className: 'dsz-session-snippet' }, highlightText(snippets.get(row.id), searchTokens))
          : null,
      ),
      // Time plus the trailing decorations are the resting strip; hovering the
      // row swaps it for the action strip, matching the official row.
      h('span', { className: 'dsz-resting' },
        h('span', { className: 'dsz-time' }, relativeTime(row.updatedAt)),
        trailingSeats.length > 0
          ? h('span', { className: 'dsz-trailing' }, renderSeatList(trailingSeats, { sessionId: row.id }, seatProps))
          : null,
      ),
      // Clicks inside the strip stay in the strip, so the menu trigger and the
      // seat occupants act without also opening the row.
      h('span', { className: 'dsz-actions', onClick: event => event.stopPropagation() },
        row.archived ? null : h(IconButton, {
          label: tt('session.move'),
          icon: h(IconFolderPlus, { size: 14 }),
          onClick: () => setDialog({ type: 'move', sessionId: row.id, title: row.title }),
        }),
        menuButton(target, tt('session.more')),
        rowActionSeats.length > 0
          ? h('span', { className: 'dsz-seat-actions' }, renderSeatList(rowActionSeats, { sessionId: row.id, displayTitle: row.title }, seatProps))
          : null,
      ),
    )
  }

  function renderGroup(node, depth, forced) {
    const hidden = hiddenBranchIds.has(node.group.id)
    if (hidden && !view.showHidden) return null
    const allRows = byGroup.map.get(node.group.id) ?? []
    const selfForced = forced || groupNameMatches(node.group.name)
    const rows = selfForced ? allRows : allRows.filter(matches)
    const childMatch = node.children.some(child => subtreeHasMatch(child, selfForced))
    if (searchTokens.length > 0 && rows.length === 0 && !childMatch) return null
    const collapsed = searchTokens.length === 0 && view.collapsed[node.group.id] !== false
    const isPinned = pinnedGroupIds.includes(node.group.id)
    const isDragging = dragInfo?.kind === 'zone' && dragInfo.id === node.group.id
    const isDropInto = dropMark?.kind === 'into' && dropMark.id === node.group.id
    return h('div', {
      key: node.group.id,
      role: 'treeitem',
      'aria-level': depth + 1,
      'aria-expanded': !collapsed,
      'data-dsz-zone-node': node.group.id,
    },
      h('div', {
        className: 'dsz-group'
          + (pressed?.kind === 'zone' && pressed.id === node.group.id ? ' is-pressed' : '')
          + (isDragging ? ' is-dragging' : '')
          + (isDropInto ? ' is-drop-into' : '')
          + (hidden ? ' is-hidden-folder' : ''),
        style: { paddingLeft: (8 + depth * 14) + 'px' },
        draggable: true,
        onMouseDown: (event) => {
          if (event.button !== 0) return
          if (event.target && event.target.closest && event.target.closest('button')) return
          setPressed({ kind: 'zone', id: node.group.id })
        },
        onClick: () => toggleGroupCollapsed(node.group.id),
        onContextMenu: event => openMenu(zoneTarget(node.group), event),
        onDragStart: (event) => {
          event.stopPropagation()
          startDrag(event, 'zone', node.group.id)
        },
        onDragEnd: clearDrag,
        onDragOver: (event) => {
          const drag = dragRef.current
          if (!drag) return
          if (drag.kind === 'session') {
            event.preventDefault()
            event.stopPropagation()
            try { event.dataTransfer.dropEffect = 'move' } catch { /* ignore */ }
            setDropMark({ kind: 'into', id: node.group.id })
            return
          }
          if (drag.kind !== 'zone' || drag.id === node.group.id) return
          event.stopPropagation()
          const rect = event.currentTarget.getBoundingClientRect()
          const ratio = (event.clientY - rect.top) / Math.max(1, rect.height)
          const place = ratio < 0.25 ? 'before' : ratio > 0.75 ? 'after' : 'into'
          const groups = stateRef.current.groups
          const parentId = place === 'into' ? node.group.id : node.group.parentId
          if (wouldCycle(groups, drag.id, parentId)) {
            setDropMark(null)
            return
          }
          event.preventDefault()
          try { event.dataTransfer.dropEffect = 'move' } catch { /* ignore */ }
          if (place === 'into') {
            setDropMark({ kind: 'into', id: node.group.id })
          } else {
            let top = rect.top - 1
            if (place === 'after') {
              const wrapper = event.currentTarget.parentElement
              const bounds = wrapper ? wrapper.getBoundingClientRect() : rect
              top = bounds.bottom - 1
            }
            setDropMark({ kind: 'line', top, left: rect.left + 6, width: Math.max(0, rect.width - 12) })
          }
        },
        onDrop: (event) => {
          const drag = dragRef.current
          if (!drag) return
          event.preventDefault()
          event.stopPropagation()
          if (drag.kind === 'session') {
            moveSession(drag.id, node.group.id)
            clearDrag()
            return
          }
          const rect = event.currentTarget.getBoundingClientRect()
          const ratio = (event.clientY - rect.top) / Math.max(1, rect.height)
          const place = ratio < 0.25 ? 'before' : ratio > 0.75 ? 'after' : 'into'
          dropOnZoneGroup(node.group, place)
        },
      },
        h(IconChevron, { size: 14, className: 'dsz-chevron' + (collapsed ? '' : ' is-open') }),
        h(IconFolder, { size: 15 }),
        h('span', { className: 'dsz-name' }, node.group.name),
        hidden ? h('span', { className: 'dsz-hidden-mark' }, tt('group.hidden')) : null,
        isPinned ? h(IconPin, { size: 12, className: 'dsz-pin-mark' }) : null,
        h('span', { className: 'dsz-count' }, searchTokens.length > 0 ? rows.length : (counts.get(node.group.id) ?? 0)),
        h('span', { className: 'dsz-actions' },
          h(IconButton, {
            label: isPinned ? tt('group.unpin') : tt('group.pin'),
            icon: h(IconPin, { size: 14 }),
            active: isPinned,
            onClick: () => toggleGroupPin(node.group.id),
          }),
          h(IconButton, {
            label: tt('group.add'),
            icon: h(IconPlus, { size: 14 }),
            onClick: (event) => {
              const rect = event.currentTarget.getBoundingClientRect()
              setMenu({
                x: rect.left,
                y: rect.bottom + 4,
                items: [
                  { label: tt('group.newChild'), onSelect: () => setDialog({ type: 'newGroup', parentId: node.group.id }) },
                  { label: tt('browser.newSessionInGroup'), onSelect: () => requestNewSession(node.group.id) },
                ],
              })
            },
          }),
          h(IconButton, {
            label: tt('group.rename'),
            icon: h(IconEdit, { size: 14 }),
            onClick: () => setDialog({ type: 'renameGroup', groupId: node.group.id }),
          }),
          h(IconButton, {
            label: tt('group.delete'),
            icon: h(IconTrash, { size: 14 }),
            danger: true,
            onClick: () => setDialog({ type: 'deleteGroup', groupId: node.group.id }),
          }),
        ),
      ),
      collapsed ? null : h('div', { role: 'group' },
        rows.map(row => renderSession(row, depth + 1)),
        node.children.map(child => renderGroup(child, depth + 1, selfForced)),
      ),
    )
  }

  function renderTempArea(bucket, depth) {
    const allRows = bucket.rows
    const selfForced = forcedTempKeys.has(bucket.key)
    const rows = selfForced ? allRows : allRows.filter(matches)
    if (searchTokens.length > 0 && rows.length === 0) return null
    const collapsed = searchTokens.length === 0 && view.collapsed[bucket.key] === true
    const isDropInto = dropMark?.kind === 'into' && dropMark.id === bucket.key
    const acceptsDrag = (drag) => {
      if (!drag || drag.kind !== 'session') return false
      const draggedWorkspace = workspaceOf.get(drag.id)
      return bucket.workspaceId === null ? draggedWorkspace === undefined : draggedWorkspace === bucket.workspaceId
    }
    return h('div', { role: 'treeitem', 'aria-level': depth + 1, 'aria-expanded': !collapsed },
      h('div', {
        className: 'dsz-group' + (isDropInto ? ' is-drop-into' : ''),
        style: { paddingLeft: (8 + depth * 14) + 'px' },
        title: bucket.path || tempLabelFor(bucket),
        onClick: () => toggleViewKey(bucket.key),
        onDragOver: (event) => {
          const drag = dragRef.current
          if (!acceptsDrag(drag)) return
          event.preventDefault()
          event.stopPropagation()
          try { event.dataTransfer.dropEffect = 'move' } catch { /* ignore */ }
          setDropMark({ kind: 'into', id: bucket.key })
        },
        onDrop: (event) => {
          const drag = dragRef.current
          if (!acceptsDrag(drag)) return
          event.preventDefault()
          event.stopPropagation()
          moveSession(drag.id, null)
          clearDrag()
        },
      },
        h(IconChevron, { size: 14, className: 'dsz-chevron' + (collapsed ? '' : ' is-open') }),
        h(IconFolder, { size: 15 }),
        h('span', { className: 'dsz-name' }, tempLabelFor(bucket)),
        h('span', { className: 'dsz-count' }, searchTokens.length > 0 ? rows.length : allRows.length),
        h('span', { className: 'dsz-actions' },
          h(IconButton, {
            label: tt('browser.newSession'),
            icon: h(IconPlus, { size: 14 }),
            onClick: () => {
              if (bucket.workspaceId === null) requestNewSession(null)
              else void createSession(bucket.workspaceId, null)
            },
          }),
        ),
      ),
      collapsed ? null : h('div', { role: 'group' }, rows.map(row => renderSession(row, depth + 1))),
    )
  }

  function renderArchived() {
    if (!view.showArchived) return null
    const visibleArchived = view.showHidden
      ? archivedRows
      : archivedRows.filter(row => !hiddenSessionIds.has(row.id))
    const rows = searchTokens.length === 0 ? visibleArchived : visibleArchived.filter(matches)
    if (rows.length === 0) return null
    const collapsed = view.collapsed.__archived__ !== false
    return h('div', { role: 'treeitem', 'aria-level': 1, 'aria-expanded': !collapsed },
      h('div', {
        className: 'dsz-group',
        style: { paddingLeft: '8px', opacity: 0.85 },
        onClick: () => {
          const collapsedState = { ...viewRef.current.collapsed }
          collapsedState.__archived__ = collapsedState.__archived__ === false
          updateView({ collapsed: collapsedState })
        },
      },
        h(IconChevron, { size: 14, className: 'dsz-chevron' + (collapsed ? '' : ' is-open') }),
        h(IconArchive, { size: 15 }),
        h('span', { className: 'dsz-name' }, tt('panel.archived')),
        h('span', { className: 'dsz-count' }, rows.length),
      ),
      collapsed ? null : h('div', { role: 'group' },
        rows.map(row => renderSession(row, 0)),
      ),
    )
  }

  const syncClass = sync === 'saving'
    ? ' is-saving'
    : (sync === 'error' || sync === 'stale' ? ' is-error' : '')
  const syncLabel = sync === 'saving'
    ? tt('panel.saving')
    : (sync === 'stale'
      ? tt('panel.stale')
      : (sync === 'error' ? tt('panel.offline') : tt('panel.saved')))

  if (!wide) {
    return h('div', { className: 'dsz-rail' },
      h(IconButton, {
        label: tt('browser.rail'),
        icon: h(IconTree, { size: 18 }),
        onClick: () => { if (typeof expandSidebar === 'function') expandSidebar() },
      }),
    )
  }

  bridge.state = state
  bridge.move = moveSession
  bridge.openMove = (sessionId, displayTitle) => {
    setDialog({ type: 'move', sessionId, title: displayTitle })
  }
  bridge.newGroup = (parentId) => {
    setDialog({ type: 'newGroup', parentId: parentId ?? null })
  }
  bridge.newSession = (workspaceId) => {
    void createSession(workspaceId, null)
  }
  bridge.toggleGroupPin = toggleGroupPin
  bridge.hideGroup = hideGroup
  bridge.unhideGroup = unhideGroup
  bridge.renameGroup = (groupId) => setDialog({ type: 'renameGroup', groupId })
  bridge.newSessionInGroup = (groupId) => requestNewSession(groupId)
  bridge.deleteGroup = (groupId) => setDialog({ type: 'deleteGroup', groupId })

  const deletePlan = dialog !== null && dialog.type === 'deleteGroup'
    ? deletePlanFor(dialog.groupId)
    : null
  const deleteRequiresStop = deletePlan !== null
    && (deletePlan.active.length > 0 || dialog.requireStop === true)

  return h('div', { className: 'dsz-browser' },
    h('div', { className: 'dsz-bhead' },
      h('button', {
        type: 'button',
        className: 'dsz-btitle-btn',
        title: tt('workspace.menu'),
        'aria-label': tt('workspace.menu'),
        onClick: (event) => {
          const rect = event.currentTarget.getBoundingClientRect()
          const workspaces = orderedWorkspaces()
          setMenu({
            x: rect.left,
            y: rect.bottom + 4,
            items: [
              ...workspaces.map(workspace => ({
                label: tt('workspace.newSessionIn', { name: workspace.title }),
                onSelect: () => createSession(workspace.workspaceId, null),
              })),
              ...(workspaces.length > 0 ? [{ separator: true }] : []),
              { label: tt('workspace.addLabel'), onSelect: addWorkspace },
              { label: tt('workspace.manage'), onSelect: () => setDialog({ type: 'workspaces' }) },
            ],
          })
        },
      },
        h('span', { className: 'dsz-btitle-text' }, tt('browser.title')),
        h(IconChevronDown, { size: 13 }),
      ),
      h('span', { className: 'dsz-sync' + syncClass, title: syncLabel, 'aria-label': syncLabel }),
      h(IconButton, {
        label: tt('workspace.newGroup'),
        icon: h(IconPlus, { size: 15 }),
        onClick: () => setDialog({ type: 'newGroup', parentId: null }),
      }),
      h(IconButton, {
        label: view.showArchived ? tt('browser.hideArchived') : tt('browser.showArchived'),
        icon: h(IconArchive, { size: 15 }),
        active: view.showArchived,
        onClick: () => updateView({ showArchived: !view.showArchived }),
      }),
      h(IconButton, {
        label: tt('browser.collapseAll'),
        icon: h(IconChevron, { size: 15 }),
        onClick: collapseAll,
      }),
      h(IconButton, {
        label: tt('browser.expandAll'),
        icon: h(IconChevronDown, { size: 15 }),
        onClick: expandAll,
      }),
      h(IconButton, {
        label: tt('operate.label'),
        icon: h(IconSliders, { size: 15 }),
        onClick: (event) => {
          const rect = event.currentTarget.getBoundingClientRect()
          setMenu({
            x: rect.left,
            y: rect.bottom + 4,
            items: [
              { label: tt('operate.export'), onSelect: exportState },
              { label: tt('operate.import'), onSelect: () => fileRef.current?.click() },
              {
                label: tt('operate.showHidden'),
                checked: view.showHidden === true,
                onSelect: () => updateView({ showHidden: !view.showHidden }),
              },
              {
                label: tt('operate.attention'),
                checked: attentionState.enabled === true,
                onSelect: () => {
                  const next = !attention.getSnapshot().enabled
                  attention.setEnabled(next)
                  if (!next) return
                  Promise.resolve(attention.requestNotifications()).then((status) => {
                    if (status !== 'granted') showToast(ttRef.current('toast.notifyDenied'))
                  }).catch(() => {})
                },
              },
              { separator: true },
              { label: tt('operate.help'), onSelect: () => setDialog({ type: 'help' }) },
            ],
          })
        },
      }),
    ),
    h('label', { className: 'dsz-search' },
      h(IconSearch, { size: 14 }),
      h('input', {
        ref: searchRef,
        value: query,
        placeholder: tt('panel.search'),
        'aria-label': tt('panel.search'),
        onChange: event => setQuery(event.target.value),
      }),
      searchTokens.length > 0
        ? h('span', { className: 'dsz-search-count' }, searching ? tt('search.loading') : tt('search.count', { n: matchCount }))
        : null,
      query !== ''
        ? h('button', {
          type: 'button',
          className: 'dsz-search-clear',
          title: tt('action.close'),
          'aria-label': tt('action.close'),
          onClick: (event) => {
            event.preventDefault()
            setQuery('')
            searchRef.current?.focus()
          },
        }, h(IconClose, { size: 12 }))
        : null,
    ),
    h('input', {
      ref: fileRef,
      type: 'file',
      accept: '.json,application/json',
      style: { display: 'none' },
      onChange: importFile,
    }),
    h('div', {
      className: 'dsz-bscroll',
      ref: scroller?.bindScrollerRef,
      role: 'tree',
      'aria-label': tt('browser.title'),
      onScroll: closeHoverCard,
    },
      !loaded && catalog.length === 0 ? h('div', { className: 'dsz-empty' }, tt('panel.loading')) : null,
      loaded && catalog.length === 0 ? h('div', { className: 'dsz-empty' }, tt('panel.empty')) : null,
      forest.map(node => renderGroup(node, 0, false)),
      tempBuckets.map(bucket => renderTempArea(bucket, 0)),
      renderArchived(),
      searchTokens.length > 0 && matchCount === 0
        ? h('div', { className: 'dsz-empty' }, tt('search.noMatches'))
        : null,
    ),
    dropMark !== null && dropMark.kind === 'line'
      ? h('div', {
        className: 'dsz-drop-line',
        style: {
          top: dropMark.top + 'px',
          left: dropMark.left + 'px',
          width: dropMark.width + 'px',
        },
      })
      : null,
    // The official hover card, in the narrow form this list needs: title, path,
    // relative time, the `sidebar.session.row.hover` occupants, then the status
    // line. Non-interactive, so it never steals a click from the row.
    hoverCard !== null
      ? h('div', {
        className: 'dsz-hovercard',
        role: 'tooltip',
        style: {
          left: hoverCard.left + 'px',
          top: hoverCard.top + 'px',
          width: hoverCard.width + 'px',
        },
      },
        h('div', { className: 'dsz-hover-title' }, hoverCard.title),
        hoverCard.cwd ? h('div', { className: 'dsz-hover-path' }, hoverCard.cwd) : null,
        h('div', { className: 'dsz-hover-time' }, relativeTime(hoverCard.updatedAt)),
        hoverSeats.length > 0
          ? h('div', { className: 'dsz-hover-seats' }, renderSeatList(hoverSeats, { sessionId: hoverCard.id }, seatProps))
          : null,
        h('div', { className: 'dsz-hover-status' }, hoverStatusLabel(hoverCard)),
      )
      : null,
    dialog !== null && dialog.type === 'newGroup'
      ? h(NameDialog, {
        tt,
        title: dialog.parentId === null ? tt('dialog.newGroup') : tt('dialog.newSubgroup'),
        initial: '',
        submitLabel: tt('action.create'),
        validate: (name) => {
          if (normalizeName(name) === '') return tt('toast.nameEmpty')
          if (siblingNameConflict(stateRef.current.groups, dialog.parentId, name)) return tt('toast.nameConflict')
          return ''
        },
        onSubmit: (name) => { if (createGroup(name, dialog.parentId)) setDialog(null) },
        onCancel: () => setDialog(null),
      })
      : null,
    dialog !== null && dialog.type === 'renameGroup'
      ? h(NameDialog, {
        tt,
        title: tt('dialog.renameGroup'),
        initial: stateRef.current.groups.find(group => group.id === dialog.groupId)?.name ?? '',
        submitLabel: tt('action.rename'),
        validate: (name) => {
          const group = stateRef.current.groups.find(candidate => candidate.id === dialog.groupId)
          if (!group) return tt('toast.actionFailed')
          if (normalizeName(name) === '') return tt('toast.nameEmpty')
          if (siblingNameConflict(stateRef.current.groups, group.parentId, name, group.id)) return tt('toast.nameConflict')
          return ''
        },
        onSubmit: (name) => { renameGroup(dialog.groupId, name); setDialog(null) },
        onCancel: () => setDialog(null),
      })
      : null,
    dialog !== null && dialog.type === 'deleteGroup' && deletePlan !== null
      ? h(ActionConfirmDialog, {
        tt,
        title: tt('dialog.deleteGroup'),
        message: deleteRequiresStop
          ? tt('dialog.deleteGroupActiveText', {
            name: deletePlan.group.name,
            active: Math.max(1, deletePlan.active.length),
            sessions: deletePlan.sessionIds.length,
          })
          : tt('dialog.deleteGroupText', {
            name: deletePlan.group.name,
            subfolders: deletePlan.removed.size - 1,
            sessions: deletePlan.sessionIds.length,
          }),
        busyMessage: tt('dialog.archiving'),
        confirmLabel: deleteRequiresStop
          ? tt('action.stopAndArchive')
          : (deletePlan.sessionIds.length > 0 ? tt('action.deleteAndArchive') : tt('action.delete')),
        danger: true,
        onConfirm: () => archiveAndDeleteGroup(dialog.groupId, deleteRequiresStop),
        onCancel: () => setDialog(null),
      })
      : null,
    dialog !== null && dialog.type === 'move'
      ? h(MoveDialog, {
        tt,
        forest,
        currentGroupId: state.assignments[dialog.sessionId] ?? null,
        onPick: (groupId) => { moveSession(dialog.sessionId, groupId); setDialog(null) },
        onCancel: () => setDialog(null),
      })
      : null,
    dialog !== null && dialog.type === 'pickWorkspace'
      ? h(PickWorkspaceDialog, {
        tt,
        workspaces: orderedWorkspaces(),
        onPick: (workspaceId) => {
          const groupId = dialog.groupId
          setDialog(null)
          void createSession(workspaceId, groupId)
        },
        onCancel: () => setDialog(null),
      })
      : null,
    dialog !== null && dialog.type === 'workspaces'
      ? h(WorkspacesDialog, {
        tt,
        workspaces: orderedWorkspaces(),
        onNewSession: (workspaceId) => {
          setDialog(null)
          void createSession(workspaceId, null)
        },
        onAdd: () => {
          setDialog(null)
          void addWorkspace()
        },
        onMenu: (workspace, element) => {
          const rect = element.getBoundingClientRect()
          try {
            ctx.contextMenus.open(workspaceTarget(workspace), { x: rect.left, y: rect.bottom + 4 })
          } catch {
            showToast(tt('toast.actionFailed'))
          }
        },
        onCancel: () => setDialog(null),
      })
      : null,
    dialog !== null && dialog.type === 'importConfirm'
      ? h(ConfirmDialog, {
        tt,
        title: tt('dialog.importTitle'),
        message: importPreview(dialog.data),
        confirmLabel: tt('dialog.importConfirm'),
        onConfirm: () => {
          const data = dialog.data
          const ok = commit(current => ({
            ...current,
            groups: data.groups,
            assignments: data.assignments,
            pinnedGroupIds: data.pinnedGroupIds ?? [],
            hiddenGroupIds: data.hiddenGroupIds ?? [],
            sessionOrder: data.sessionOrder ?? {},
          }))
          setDialog(null)
          if (ok) showToast(tt('toast.imported'))
        },
        onCancel: () => setDialog(null),
      })
      : null,
    dialog !== null && dialog.type === 'help'
      ? h(HelpDialog, { tt, onClose: () => setDialog(null) })
      : null,
    menu !== null
      ? h(RowMenu, {
        x: menu.x,
        y: menu.y,
        items: menu.items,
        onClose: () => setMenu(null),
      })
      : null,
    toast !== null ? h('div', { className: 'dsz-toast is-inline' }, toast) : null,
  )
}

/** Find a zone node in a built forest. */
function findZoneNode(nodes, id) {
  for (const node of nodes) {
    if (node.group.id === id) return node
    const found = findZoneNode(node.children, id)
    if (found) return found
  }
  return null
}

/** Wrap matched search keywords in <mark> nodes; tokens are already lower-cased. */
function highlightText(text, tokens) {
  if (!tokens || tokens.length === 0 || typeof text !== 'string' || text === '') return text
  const lower = text.toLocaleLowerCase()
  const ranges = []
  for (const token of tokens) {
    if (!token) continue
    let from = 0
    while (from <= lower.length) {
      const at = lower.indexOf(token, from)
      if (at < 0) break
      ranges.push([at, at + token.length])
      from = at + Math.max(1, token.length)
    }
  }
  if (ranges.length === 0) return text
  ranges.sort((left, right) => left[0] - right[0])
  const merged = []
  for (const range of ranges) {
    const last = merged[merged.length - 1]
    if (last && range[0] <= last[1]) last[1] = Math.max(last[1], range[1])
    else merged.push([range[0], range[1]])
  }
  const out = []
  let cursor = 0
  for (const [start, end] of merged) {
    if (start > cursor) out.push(text.slice(cursor, start))
    out.push(h('mark', { key: 'hit-' + start, className: 'dsz-hit' }, text.slice(start, end)))
    cursor = end
  }
  if (cursor < text.length) out.push(text.slice(cursor))
  return out
}

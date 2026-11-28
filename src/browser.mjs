/**
 * Inline session browser for the group mode.
 *
 * Registered into `sidebar.workspaces` only while the group mode is active. It
 * keeps the official workspace rows, uses the official shared context menus for
 * every native action (pin, rename, fork, copy id, open in app, archive), and
 * adds the group tree between workspaces and sessions.
 */

function makeBrowser(ctx, bridge) {
  return function SessionGroupsBrowserSlot(props) {
    const tt = translator(props.t)
    return h(BrowserBoundary, {
      fallback: h('div', { className: 'dsz-empty' }, tt('toast.actionFailed')),
    }, h(SessionGroupsBrowser, { ...props, ctx, bridge }))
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
  const [sync, setSync] = useState('loading')
  const [loaded, setLoaded] = useState(false)
  const [query, setQuery] = useState('')
  const [searchIds, setSearchIds] = useState(() => new Set())
  const [view, setView] = useState(() => loadView())
  const viewRef = useRef(view)
  const [dialog, setDialog] = useState(null)
  const [menu, setMenu] = useState(null)
  const [toast, setToast] = useState(null)
  const [hoverCard, setHoverCard] = useState(null)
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
            version: 1,
            groups: next.groups,
            assignments: next.assignments,
            // Pinned groups are part of the state; omitting them here made the
            // Host validate the payload as "no pins" and echo that back, wiping
            // every pin after the next save.
            pinnedGroupIds: next.pinnedGroupIds ?? [],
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
    const previous = stateRef.current
    const draft = {
      ...previous,
      groups: previous.groups.map(group => ({ ...group })),
      assignments: { ...previous.assignments },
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

  useEffect(() => {
    let alive = true
    fetch(ROUTE, { headers: { accept: 'application/json' } })
      .then(response => {
        if (!response.ok) throw new Error('HTTP ' + response.status)
        return response.json()
      })
      .then(current => {
        if (!alive) return
        applyState(current)
        setSync('idle')
        setLoaded(true)
      })
      .catch(() => {
        if (!alive) return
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
    const text = query.trim()
    if (text.length < 2 || typeof ctx.sessions?.search !== 'function') {
      setSearchIds(new Set())
      return
    }
    const controller = new AbortController()
    const timer = setTimeout(() => {
      ctx.sessions.search(text, controller.signal)
        .then((result) => {
          if (controller.signal.aborted) return
          const items = result && result.ok === true ? result.value?.items : null
          setSearchIds(new Set(Array.isArray(items)
            ? items.map(item => item.sessionId).filter(Boolean)
            : []))
        })
        .catch(() => { if (!controller.signal.aborted) setSearchIds(new Set()) })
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
  const workspaceOf = useMemo(() => {
    const map = new Map()
    for (const workspace of wsSnap.items ?? []) {
      for (const sessionId of workspace.sessionIds) map.set(sessionId, workspace.workspaceId)
    }
    return map
  }, [wsSnap.items])

  const workspaceViews = useMemo(() => (wsSnap.items ?? []).map(workspace => {
    const rows = catalog.filter(row => !row.archived && workspaceOf.get(row.id) === workspace.workspaceId)
    const byGroup = new Map()
    const loose = []
    for (const row of rows) {
      const groupId = state.assignments[row.id]
      if (groupId !== undefined && groupIds.has(groupId)) {
        const list = byGroup.get(groupId) ?? []
        list.push(row)
        byGroup.set(groupId, list)
      } else {
        loose.push(row)
      }
    }
    for (const list of byGroup.values()) sortRows(list)
    sortRows(loose)
    return {
      workspace,
      rows,
      byGroup,
      loose,
      counts: groupCounts(forest, state.assignments, rows.map(row => row.id)),
    }
  }), [wsSnap.items, catalog, workspaceOf, state.assignments, groupIds, forest])

  const archivedRows = useMemo(() => sortRows(catalog.filter(row => row.archived)), [catalog])
  const totalSessions = catalog.filter(row => !row.archived).length
  const leadingSeats = useMemo(() => readSeats(ctx, 'sidebar.session.row.leading'), [ctx, seatRevision])
  const trailingSeats = useMemo(() => readSeats(ctx, 'sidebar.session.row.trailing'), [ctx, seatRevision])
  const rowActionSeats = useMemo(() => readSeats(ctx, 'sidebar.workspaces.session.row.action'), [ctx, seatRevision])
  const hoverSeats = useMemo(() => readSeats(ctx, 'sidebar.session.row.hover'), [ctx, seatRevision])
  const q = query.trim().toLocaleLowerCase()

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

  // Startup layout: every group starts folded, while each workspace and its
  // Loose bucket starts open so the temporary area is immediately visible.
  useEffect(() => {
    if (startupLayoutRef.current) return
    const workspaces = wsSnap.items ?? []
    if (workspaces.length === 0) return
    if (!loaded && state.groups.length === 0) return
    startupLayoutRef.current = true
    const collapsed = {}
    for (const group of state.groups) collapsed[group.id] = true
    for (const workspace of workspaces) {
      collapsed['ws:' + workspace.workspaceId] = false
      collapsed['loose:' + workspace.workspaceId] = false
    }
    collapsed.__archived__ = true
    updateView({ collapsed })
  }, [loaded, state.groups, wsSnap.items, updateView])
  const matches = useCallback((row) => q === ''
    || searchIds.has(row.id)
    || row.title.toLocaleLowerCase().includes(q)
    || row.id.toLocaleLowerCase().includes(q), [q, searchIds])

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
      return { ...current, assignments }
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

  function deleteGroup(groupId) {
    const group = stateRef.current.groups.find(candidate => candidate.id === groupId)
    if (!group) return
    const parentId = group.parentId
    const removed = new Set([groupId, ...descendantIds(stateRef.current.groups, groupId)])
    commit(current => {
      const assignments = {}
      for (const [sessionId, assigned] of Object.entries(current.assignments)) {
        if (!removed.has(assigned)) assignments[sessionId] = assigned
      }
      return {
        ...current,
        groups: current.groups
          .filter(candidate => !removed.has(candidate.id))
          .map(candidate => removed.has(candidate.parentId) ? { ...candidate, parentId } : candidate),
        assignments,
        pinnedGroupIds: (current.pinnedGroupIds ?? []).filter(id => !removed.has(id)),
      }
    })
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

  function exportState() {
    const blob = new Blob([JSON.stringify({
      version: 1,
      groups: state.groups,
      assignments: state.assignments,
      pinnedGroupIds: state.pinnedGroupIds ?? [],
    }, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = 'session-zones.json'
    document.body.appendChild(link)
    link.click()
    link.remove()
    URL.revokeObjectURL(url)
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
      const ok = commit(current => ({
        ...current,
        groups: checked.state.groups,
        assignments: checked.state.assignments,
        pinnedGroupIds: checked.state.pinnedGroupIds ?? [],
      }))
      if (ok) showToast(tt('toast.imported'))
    } catch {
      showToast(tt('toast.invalidImport'))
    }
  }

  function collapseAll() {
    const collapsed = {}
    for (const group of state.groups) collapsed[group.id] = true
    for (const workspace of wsSnap.items ?? []) collapsed['ws:' + workspace.workspaceId] = true
    collapsed.__archived__ = true
    updateView({ collapsed })
  }

  function expandAll() {
    const collapsed = {}
    for (const group of state.groups) collapsed[group.id] = false
    for (const workspace of wsSnap.items ?? []) {
      collapsed['ws:' + workspace.workspaceId] = false
      collapsed['loose:' + workspace.workspaceId] = false
    }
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
    if (menu !== null || dialog !== null) return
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

  function subtreeHasMatch(node, workspaceView) {
    const rows = workspaceView.byGroup.get(node.group.id) ?? []
    if (rows.some(matches)) return true
    return node.children.some(child => subtreeHasMatch(child, workspaceView))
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
      className: 'dsz-session' + (row.current ? ' is-current' : '') + (row.archived ? ' is-archived' : ''),
      style: { paddingLeft: (8 + depth * 14 + 18) + 'px' },
      role: 'treeitem',
      'aria-level': depth + 1,
      draggable: !row.archived,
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
      onDragStart: (event) => {
        closeHoverCard()
        event.dataTransfer.setData('text/x-dsz-session', row.id)
        event.dataTransfer.effectAllowed = 'move'
      },
    },
      leading,
      h('span', { className: 'dsz-session-title' }, row.title),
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

  function renderGroup(node, workspaceView, depth) {
    const rows = (workspaceView.byGroup.get(node.group.id) ?? []).filter(matches)
    const childMatch = node.children.some(child => subtreeHasMatch(child, workspaceView))
    if (q !== '' && rows.length === 0 && !childMatch) return null
    const collapsed = q === '' && view.collapsed[node.group.id] !== false
    const isPinned = pinnedGroupIds.includes(node.group.id)
    return h('div', { key: node.group.id, role: 'treeitem', 'aria-level': depth + 1, 'aria-expanded': !collapsed },
      h('div', {
        className: 'dsz-group',
        style: { paddingLeft: (8 + depth * 14) + 'px' },
        onClick: () => toggleGroupCollapsed(node.group.id),
        onDragOver: (event) => {
          if (Array.from(event.dataTransfer.types).includes('text/x-dsz-session')) {
            event.preventDefault()
            event.dataTransfer.dropEffect = 'move'
          }
        },
        onDrop: (event) => {
          event.preventDefault()
          const sessionId = event.dataTransfer.getData('text/x-dsz-session')
          if (sessionId) moveSession(sessionId, node.group.id)
        },
      },
        h(IconChevron, { size: 14, className: 'dsz-chevron' + (collapsed ? '' : ' is-open') }),
        h(IconFolder, { size: 15 }),
        h('span', { className: 'dsz-name' }, node.group.name),
        isPinned ? h(IconPin, { size: 12, className: 'dsz-pin-mark' }) : null,
        h('span', { className: 'dsz-count' }, workspaceView.counts.get(node.group.id) ?? 0),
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
                  { label: tt('browser.newSessionInGroup'), onSelect: () => createSession(workspaceView.workspace.workspaceId, node.group.id) },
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
        node.children.map(child => renderGroup(child, workspaceView, depth + 1)),
      ),
    )
  }

  function renderLoose(workspaceView, depth) {
    const rows = workspaceView.loose.filter(matches)
    if (q !== '' && rows.length === 0 && workspaceView.loose.length > 0) return null
    const key = 'loose:' + workspaceView.workspace.workspaceId
    const collapsed = q === '' && view.collapsed[key] === true
    return h('div', { role: 'treeitem', 'aria-level': depth + 1, 'aria-expanded': !collapsed },
      h('div', {
        className: 'dsz-group',
        style: { paddingLeft: (8 + depth * 14) + 'px' },
        onClick: () => toggleViewKey(key),
        onDragOver: (event) => {
          if (Array.from(event.dataTransfer.types).includes('text/x-dsz-session')) {
            event.preventDefault()
            event.dataTransfer.dropEffect = 'move'
          }
        },
        onDrop: (event) => {
          event.preventDefault()
          const sessionId = event.dataTransfer.getData('text/x-dsz-session')
          if (sessionId) moveSession(sessionId, null)
        },
      },
        h(IconChevron, { size: 14, className: 'dsz-chevron' + (collapsed ? '' : ' is-open') }),
        h(IconFolder, { size: 15 }),
        h('span', { className: 'dsz-name' }, tt('panel.temp')),
        h('span', { className: 'dsz-count' }, workspaceView.loose.length),
        h('span', { className: 'dsz-actions' },
          h(IconButton, {
            label: tt('browser.newSession'),
            icon: h(IconPlus, { size: 14 }),
            onClick: () => createSession(workspaceView.workspace.workspaceId, null),
          }),
        ),
      ),
      collapsed ? null : h('div', { role: 'group' }, rows.map(row => renderSession(row, depth + 1))),
    )
  }

  function renderWorkspace(workspaceView, index) {
    const workspace = workspaceView.workspace
    const key = 'ws:' + workspace.workspaceId
    const collapsed = q === '' && view.collapsed[key] === true
    const target = workspaceTarget(workspace)
    const hasRows = workspaceView.rows.some(matches) || workspaceView.byGroup.size > 0
    if (q !== '' && !hasRows && workspaceView.loose.every(row => !matches(row))) return null
    const primary = index === 0
    return h('div', { key: workspace.workspaceId, className: 'dsz-wsnode' },
      h('div', {
        className: 'dsz-wsrow',
        role: 'treeitem',
        'aria-level': 1,
        'aria-expanded': !collapsed,
        onClick: () => toggleViewKey(key),
        onContextMenu: event => openMenu(target, event),
      },
        h(IconChevron, { size: 14, className: 'dsz-chevron' + (collapsed ? '' : ' is-open') }),
        h(IconFolder, { size: 15 }),
        h('span', { className: 'dsz-wsname' }, workspace.title),
        h('span', { className: 'dsz-count' }, workspaceView.rows.length),
        h('span', { className: 'dsz-actions' },
          h(IconButton, {
            label: tt('workspace.add'),
            icon: h(IconPlus, { size: 14 }),
            onClick: (event) => {
              const rect = event.currentTarget.getBoundingClientRect()
              setMenu({
                x: rect.left,
                y: rect.bottom + 4,
                items: [
                  { label: tt('workspace.newGroup'), onSelect: () => setDialog({ type: 'newGroup', parentId: null }) },
                  { label: tt('workspace.newSession'), onSelect: () => createSession(workspace.workspaceId, null) },
                ],
              })
            },
          }),
          menuButton(target, tt('browser.workspaceMenu')),
        ),
      ),
      collapsed ? null : h('div', { role: 'group' },
        forest.map(node => {
          const rows = workspaceView.byGroup.get(node.group.id) ?? []
          if (!primary && q === '' && rows.length === 0 && !node.children.some(child => subtreeHasMatch(child, workspaceView))) {
            return null
          }
          return renderGroup(node, workspaceView, 1)
        }),
        renderLoose(workspaceView, 1),
      ),
    )
  }

  function renderArchived() {
    if (!view.showArchived) return null
    const rows = q === '' ? archivedRows : archivedRows.filter(matches)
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
        rows.map(row => renderSession(row, 1)),
      ),
    )
  }

  const syncClass = sync === 'saving' ? ' is-saving' : (sync === 'error' ? ' is-error' : '')
  const syncLabel = sync === 'saving' ? tt('panel.saving') : (sync === 'error' ? tt('panel.offline') : tt('panel.saved'))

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

  return h('div', { className: 'dsz-browser' },
    h('div', { className: 'dsz-bhead' },
      h('span', { className: 'dsz-btitle' }, tt('browser.title')),
      h('span', { className: 'dsz-sync' + syncClass, title: syncLabel, 'aria-label': syncLabel }),
      h(IconButton, {
        label: tt('browser.addWorkspace'),
        icon: h(IconPlus, { size: 15 }),
        onClick: addWorkspace,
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
      h(IconButton, { label: tt('panel.import'), icon: h(IconUpload, { size: 15 }), onClick: () => fileRef.current?.click() }),
      h(IconButton, { label: tt('panel.export'), icon: h(IconDownload, { size: 15 }), onClick: exportState }),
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
      workspaceViews.map((workspaceView, index) => renderWorkspace(workspaceView, index)),
      renderArchived(),
    ),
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
    dialog !== null && dialog.type === 'deleteGroup'
      ? h(ConfirmDialog, {
        tt,
        title: tt('dialog.deleteGroup'),
        message: tt('dialog.deleteGroupText', {
          name: stateRef.current.groups.find(group => group.id === dialog.groupId)?.name ?? '',
        }),
        confirmLabel: tt('action.delete'),
        danger: true,
        onConfirm: () => { deleteGroup(dialog.groupId); setDialog(null) },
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

/**
 * Render smoke for the inline sidebar browser.
 *
 * The plugin ships a hand-written classic script and the workspace has no
 * React install, so this harness supplies a tiny hook shim and walks the
 * element tree once. It catches the cheap-but-fatal class of mistakes in the
 * render path (undefined helpers, wrong prop names, seat bridge shape) that
 * `smoke-load` cannot see because it never calls a component.
 *
 * Run: node scripts/render-smoke.mjs
 */
import fs from 'node:fs'
import vm from 'node:vm'
import assert from 'node:assert/strict'

const code = fs.readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8')

// --- tiny React ------------------------------------------------------------
let hookMemory = []
let hookCursor = 0

const Component = class {
  constructor(props) {
    this.props = props
    this.state = {}
  }
  setState() {}
}
Component.prototype.isReactComponent = true

const React = {
  createElement(type, props, ...children) {
    const merged = Object.assign({}, props || {})
    if (children.length === 1) merged.children = children[0]
    else if (children.length > 1) merged.children = children
    return { type, props: merged }
  },
  Component,
  useState(initial) {
    const index = hookCursor++
    if (!(index in hookMemory)) hookMemory[index] = typeof initial === 'function' ? initial() : initial
    return [hookMemory[index], () => {}]
  },
  useEffect() {},
  useLayoutEffect() {},
  useRef(initial) {
    const index = hookCursor++
    if (!(index in hookMemory)) hookMemory[index] = { current: initial }
    return hookMemory[index]
  },
  useMemo(factory) {
    const index = hookCursor++
    if (!(index in hookMemory)) hookMemory[index] = factory()
    return hookMemory[index]
  },
  useCallback(fn) {
    const index = hookCursor++
    if (!(index in hookMemory)) hookMemory[index] = fn
    return hookMemory[index]
  },
  useSyncExternalStore(_subscribe, snapshot) {
    return snapshot()
  },
}

function renderComponent(type, props) {
  const savedMemory = hookMemory
  const savedCursor = hookCursor
  hookMemory = []
  hookCursor = 0
  try {
    return type(props)
  } finally {
    hookMemory = savedMemory
    hookCursor = savedCursor
  }
}

function flatten(node, out, nodes) {
  if (node === null || node === undefined || node === false || node === true) return
  if (Array.isArray(node)) {
    for (const child of node) flatten(child, out, nodes)
    return
  }
  if (typeof node === 'string' || typeof node === 'number') {
    out.push(String(node))
    return
  }
  const { type, props } = node
  if (typeof type === 'function') {
    if (type.prototype instanceof Component) {
      const instance = new type(props || {})
      flatten(instance.render(), out, nodes)
      return
    }
    flatten(renderComponent(type, props || {}), out, nodes)
    return
  }
  if (typeof type === 'string' && nodes) nodes.push(node)
  if (props && props.children !== undefined) flatten(props.children, out, nodes)
}

// --- fake page -------------------------------------------------------------
const now = Date.now()
// Serve the browser half from the pre-1.0 storage keys: the component must fall
// back to them, which is what keeps an upgraded install from losing its tree
// and collapsed layout for one render.
let legacyStorage = true
let showHiddenView = false
const cachedState = {
  version: 2,
  revision: 4,
  groups: [
    { id: 'g-course', name: '课程学习', parentId: null, order: 0 },
    { id: 'g-csapp', name: 'csapp', parentId: 'g-course', order: 0 },
    { id: 'g-hidden', name: '隐藏目录', parentId: null, order: 1 },
  ],
  assignments: { 's-1': 'g-csapp', 's-5': 'g-hidden' },
  pinnedGroupIds: ['g-course'],
  hiddenGroupIds: ['g-hidden'],
  sessionOrder: { 'g-csapp': ['s-1'] },
  updatedAt: now,
}

const workspacesSnapshot = {
  items: [
    {
      workspaceId: 'ws-1',
      title: 'dsh工作区',
      path: 'C:/Users/qianj/Desktop/dsh工作区',
      sessionIds: ['s-1', 's-2', 's-3'],
    },
    {
      workspaceId: 'ws-2',
      title: '项目二',
      path: 'C:/second',
      sessionIds: ['s-4', 's-5'],
    },
  ],
  archivedSessionIds: [],
  pinnedSessionIds: [],
}

const sessionsSnapshot = {
  ids: ['s-1', 's-2', 's-3', 's-4', 's-5'],
  byId: {
    's-1': { displayTitle: 'CSAPP作业', title: 'CSAPP作业', cwd: 'C:/w', updatedAt: now, running: false, origin: 'user' },
    's-2': { displayTitle: '天气', title: '天气', cwd: 'C:/w', updatedAt: now, running: false, origin: 'user' },
    's-3': { displayTitle: '新会话', title: '', cwd: 'C:/w', updatedAt: now, running: false, origin: 'user', blank: true, retainedBy: { mainView: 1 } },
    's-4': { displayTitle: '第二个项目', title: '第二个项目', cwd: 'C:/second', updatedAt: now, running: false, origin: 'user' },
    's-5': { displayTitle: '隐藏会话', title: '隐藏会话', cwd: 'C:/second', updatedAt: now, running: false, origin: 'user' },
  },
}

const leadingSeat = (props) => React.createElement('span', { className: 'fake-leading' }, 'LEADING')
const openedMenus = []
let registeredOverlay = null
let registeredHelpOverlay = null
let statuses = new Map()
const statusListeners = new Set()
const statusService = {
  getSnapshot: () => statuses,
  subscribe: (listener) => {
    statusListeners.add(listener)
    return () => { statusListeners.delete(listener) }
  },
}
function setStatuses(values) {
  statuses = new Map(Object.entries(values))
  for (const listener of [...statusListeners]) listener()
}

const sandbox = {
  console,
  setTimeout,
  clearTimeout,
  Date,
  Math,
  JSON,
  AbortController,
  Blob: class {},
  URL: { createObjectURL: () => '', revokeObjectURL: () => {} },
  navigator: { clipboard: { writeText: async () => {} } },
  localStorage: {
    getItem: (key) => {
      const cacheKey = legacyStorage ? 'dsh.session-groups.cache.v1' : 'dsh.session-zones.cache.v1'
      const viewKey = legacyStorage ? 'dsh.session-groups.view.v1' : 'dsh.session-zones.view.v1'
      if (key === cacheKey) return JSON.stringify(cachedState)
      if (key === 'dsh.session-zones.attention.v1') return JSON.stringify({ enabled: true })
      // Start with both groups expanded so the whole tree is rendered here.
      if (key === viewKey) {
        return JSON.stringify({
          collapsed: { 'g-course': false, 'g-csapp': false, 'g-hidden': false },
          showHidden: showHiddenView,
        })
      }
      return null
    },
    setItem: () => {},
    removeItem: () => {},
  },
  document: {
    querySelector: () => null,
    createElement: () => ({ setAttribute: () => {}, remove: () => {}, textContent: '', click: () => {} }),
    head: { appendChild: () => {} },
    body: { appendChild: () => {}, removeChild: () => {} },
    addEventListener: () => {},
    removeEventListener: () => {},
  },
  fetch: async (url) => {
    if (String(url).includes('/attention')) {
      return { ok: true, status: 200, json: async () => ({ ok: true, native: false, actions: [] }) }
    }
    return { ok: false, status: 500 }
  },
}
sandbox.window = sandbox
sandbox.window.innerWidth = 1440
sandbox.window.innerHeight = 900

let registered = null
sandbox.window.__ModuleLoader__ = {
  load(config) {
    const plugin = config.factory((name) => {
      if (name === 'react') return React
      throw new Error('unexpected module: ' + name)
    })
    const ctx = {
      effect: (fn) => { fn(); return () => {} },
      locale: { register: () => () => {}, bind: () => (key) => key },
      slots: {
        inject: (_name, factory) => { factory(); return () => {} },
        register: (options, component) => {
          if (options.name === 'sidebar.workspaces') registered = component
          if (options.name === 'shell.overlay' && options.id === 'session-zones.attention') registeredOverlay = component
          if (options.name === 'shell.overlay' && options.id === 'session-zones.help') registeredHelpOverlay = component
          return () => {}
        },
        // Only the leading seat is occupied; the other seats stay empty.
        entries: (name) => name === 'sidebar.session.row.leading'
          ? [{ id: 'fake-leading', component: leadingSeat, inject: () => ({}) }]
          : [],
        subscribe: () => () => {},
      },
      contextMenus: {
        open: (target, point) => { openedMenus.push({ target, point }) },
        register: () => () => {},
      },
      workspaces: {
        list: { subscribe: () => () => {}, getSnapshot: () => workspacesSnapshot },
      },
      sessions: {
        list: { subscribe: () => () => {}, getSnapshot: () => sessionsSnapshot },
        search: async () => ({ ok: true, value: { items: [] } }),
      },
      uiWorkspace: {
        openSession: () => {},
        connectWorkspace: async () => 's-new',
        pickDirectory: async () => null,
      },
      remote: {},
      uiSession: { sessionStatus: statusService },
    }
    plugin.apply(ctx)
  },
}

vm.createContext(sandbox)
vm.runInContext(code, sandbox)

assert.ok(registered !== null, 'the inline browser must be registered')

const browserProps = () => ({
  wide: true,
  t: (key) => key,
  expandSidebar: () => {},
  renderFactorySlot: () => null,
  useSessionStatus: () => ({ get: () => undefined }),
  useSectionScroller: () => null,
})

const tree = []
const elements = []
flatten(registered(browserProps()), tree, elements)

const text = tree.join('|')
assert.ok(text.includes('课程学习'), 'top-level group renders')
assert.ok(text.includes('csapp'), 'subgroup renders')
assert.ok(text.includes('CSAPP作业'), 'assigned session renders')
assert.ok(text.includes('天气'), 'loose session renders')
assert.ok(!text.includes('dsh工作区'), 'workspaces are no longer tree rows')
assert.ok(text.includes('LEADING'), 'official leading seat is mounted')
assert.equal((text.match(/panel\.tempWorkspace/g) || []).length, 2, 'each workspace gets its own Loose bucket')
assert.ok(text.includes('第二个项目'), 'a second workspace Loose session renders')
assert.ok(!text.includes('隐藏会话') && !text.includes('隐藏目录'), 'hidden folders and their sessions stay hidden by default')
assert.ok(!text.includes('dsz-hovercard'), 'the hover card stays closed until hovered')
assert.ok(code.includes("tt('operate.label')"), 'the Operations entry replaces the import/export icons')
assert.ok(code.includes('sessionOrder: normalizeSessionOrder(next.sessionOrder'), 'the save payload must carry sessionOrder')
assert.ok(code.includes('hiddenGroupIds: next.hiddenGroupIds'), 'the save payload must carry hiddenGroupIds')
assert.ok(code.includes("operate.showHidden"), 'the Operations menu exposes the hidden-folder toggle')
assert.ok(code.includes("operate.attention"), 'the Operations menu exposes the alert toggle')

const rowText = (node) => {
  const parts = []
  flatten(node, parts)
  return parts.join('')
}
const sessionRow = (label) => elements.find(node =>
  typeof node.props?.className === 'string'
  && node.props.className.split(' ').includes('dsz-session')
  && rowText(node).includes(label))
const draggableRow = sessionRow('CSAPP作业')
assert.ok(draggableRow, 'a regular session row renders')
assert.equal(draggableRow.props.draggable, true, 'a regular session row is draggable')

// Official drop targets (composer reference, right sidebar) listen for
// application/x-dsh-session on the document after dragstart bubbles.
const transferred = {}
const dragEvent = {
  dataTransfer: {
    effectAllowed: '',
    setData: (type, value) => { transferred[type] = value },
    setDragImage: () => {},
  },
  stopPropagation: () => { throw new Error('session dragstart must bubble to document listeners') },
  preventDefault: () => {},
}
draggableRow.props.onDragStart(dragEvent)
assert.equal(dragEvent.dataTransfer.effectAllowed, 'copyMove', 'session drags allow copy and move')
assert.equal(transferred['application/x-dsh-session'], 's-1', 'session drag carries the official MIME type')
assert.equal(transferred['text/plain'], 's-1', 'session drag carries a plain-text fallback')
assert.equal(transferred['text/x-dsz-session'], 's-1', 'session drag keeps the plugin MIME type')

const blankRow = sessionRow('新会话')
assert.ok(blankRow, 'the current blank session row renders')
assert.equal(blankRow.props.draggable, false, 'blank sessions are not draggable, like the official sidebar')
assert.equal(blankRow.props.onDragStart, undefined, 'blank sessions cannot reference themselves')

const groupRow = elements.find(node =>
  typeof node.props?.className === 'string'
  && node.props.className.split(' ').includes('dsz-group')
  && rowText(node).includes('课程学习'))
assert.ok(groupRow?.props.onContextMenu, 'the folder row opens a context menu')
let prevented = false
let stopped = false
groupRow.props.onContextMenu({
  clientX: 10,
  clientY: 20,
  preventDefault: () => { prevented = true },
  stopPropagation: () => { stopped = true },
})
assert.equal(openedMenus.length, 1, 'the folder context menu is opened through the official menu service')
assert.equal(openedMenus[0].target.kind, 'dsh-session-zone')
assert.equal(openedMenus[0].target.value.groupId, 'g-course')
assert.ok(prevented && stopped, 'the folder contextmenu event is consumed')

// Guard the state payload: the Host drops unknown fields, so a save that
// forgets pinnedGroupIds silently clears every group pin.
assert.ok(
  code.includes('pinnedGroupIds: next.pinnedGroupIds'),
  'the save payload must carry pinnedGroupIds',
)

// Second pass with the current storage keys, so both the migrated and the
// fresh-install paths are rendered.
legacyStorage = false
const freshTree = []
flatten(registered(browserProps()), freshTree)
assert.ok(freshTree.join('|').includes('课程学习'), 'the current cache key renders the tree')

showHiddenView = true
const hiddenTree = []
flatten(registered(browserProps()), hiddenTree)
const hiddenText = hiddenTree.join('|')
assert.ok(hiddenText.includes('隐藏目录'), 'Show hidden folders reveals the folder')
assert.ok(hiddenText.includes('隐藏会话'), 'Show hidden folders reveals its sessions')

// --- usage-guide overlay ---------------------------------------------------
assert.ok(registeredHelpOverlay !== null, 'the usage-guide overlay is registered on shell.overlay')
assert.equal(registeredHelpOverlay({ t: key => key }), null, 'the usage guide starts closed')
assert.ok(code.includes('.dsz-help-mask{position:fixed;inset:0;'), 'the guide uses a viewport-level fixed mask')
assert.ok(code.includes('.dsz-help-dialog{') && code.includes('width:min(760px,100%)'), 'the guide opens as a wide centered dialog')
assert.ok(code.includes('.dsz-help-body{') && code.includes('font-size:14px'), 'the guide body uses a normal reading size')

// --- attention overlay ------------------------------------------------------
assert.ok(registeredOverlay !== null, 'the attention overlay is registered on shell.overlay')
// Let the Startup capability probe settle on the non-native fallback.
await new Promise(resolve => setTimeout(resolve, 0))
const overlayProps = { t: key => key === 'attention.tool' ? 'Tool: {name}' : key }
assert.ok(registeredOverlay(overlayProps) === null, 'no notices are shown with no attention entries')

const approvalAnswers = []
const approval = {
  kind: 'approval',
  key: 'approval:7',
  toolName: 'pwsh',
  reason: 'escalate sandbox to workspace-write: test',
  displayReason: { zh: '允许本次操作使用 workspace-write 权限：测试', en: 'Allow this operation' },
  callId: undefined,
  answerable: true,
  answer(decision) {
    return new Promise(resolve => {
      setImmediate(() => {
        approvalAnswers.push(decision)
        approval.answerable = false
        resolve()
      })
    })
  },
}
setStatuses({
  's-2': {
    running: false,
    completionUnread: false,
    completionFailed: false,
    pendingInteraction: approval,
  },
})
const overlayTree = []
const overlayElements = []
flatten(registeredOverlay(overlayProps), overlayTree, overlayElements)
const overlayText = overlayTree.join('|')
assert.ok(overlayText.includes('attention.approval'), 'an approval entry renders its title')
assert.ok(overlayText.includes('pwsh'), 'an approval entry identifies the requesting tool')
assert.ok(overlayText.includes('天气'), 'an approval entry names the Session')
assert.ok(overlayText.includes('attention.allowOnce'), 'an approval entry offers the one-shot allow action')
const allow = overlayElements.find(node =>
  typeof node.props?.className === 'string' && node.props.className.includes('dsz-attn-btn is-allow'))
assert.ok(allow?.props.onClick, 'the allow action is clickable')
allow.props.onClick()
assert.equal(approvalAnswers.length, 0, 'the decision waits for the Live approval response')
await new Promise(resolve => setImmediate(resolve))
assert.deepEqual(approvalAnswers, ['allowed-once'], 'the overlay answers the exact official approval')
assert.ok(registeredOverlay(overlayProps) === null, 'the answered approval card is removed')
setStatuses({})

const heldTimers = new Map()
let heldId = 900001
const originalSetTimeout = sandbox.setTimeout
const originalClearTimeout = sandbox.clearTimeout
sandbox.setTimeout = (callback, ms) => {
  if (ms === 10000) {
    const id = heldId++
    heldTimers.set(id, callback)
    return id
  }
  return originalSetTimeout(callback, ms)
}
sandbox.clearTimeout = (id) => {
  if (heldTimers.delete(id)) return
  originalClearTimeout(id)
}
setStatuses({ 's-1': { running: true, completionUnread: false, completionFailed: false } })
setStatuses({ 's-1': { running: false, completionUnread: true, completionFailed: false } })
const doneTree = []
flatten(registeredOverlay(overlayProps), doneTree)
const doneText = doneTree.join('|')
assert.ok(doneText.includes('attention.done'), 'a completion entry renders after the official unread flag arrives')
assert.ok(doneText.includes('CSAPP作业'), 'a completion entry names the Session')
assert.ok(doneText.includes('attention.view'), 'a completion entry offers a view action')
const held = [...heldTimers.values()]
assert.equal(held.length, 1, 'the in-app completion notice has one expiry timer')
held[0]()
assert.ok(registeredOverlay(overlayProps) === null, 'the completion notice expires from the overlay')

console.log('render-smoke ok:', tree.length + ' text nodes')

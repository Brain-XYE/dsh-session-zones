import fs from 'node:fs'
import vm from 'node:vm'
import assert from 'node:assert/strict'

const code = fs.readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8')
const React = {
  createElement: () => ({}),
  Component: class {},
  useState: () => [undefined, () => {}],
  useEffect: () => {},
  useLayoutEffect: () => {},
  useRef: () => ({ current: undefined }),
  useMemo: fn => fn(),
  useCallback: fn => fn,
  useSyncExternalStore: () => ({}),
}

const events = []
const sandbox = {
  console,
  setTimeout,
  clearTimeout,
  Date,
  Math,
  JSON,
  Blob: class {},
  URL: { createObjectURL: () => '', revokeObjectURL: () => {} },
  navigator: { clipboard: { writeText: async () => {} } },
  localStorage: {
    getItem: (key) => key === 'dsh.session-zones.view.v1' ? JSON.stringify({ mode: 'native' }) : null,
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
  fetch: async () => ({ ok: false, status: 500 }),
}
sandbox.window = sandbox
sandbox.window.__ModuleLoader__ = {
  load(config) {
    events.push(['load', config.id])
    const plugin = config.factory(name => {
      if (name === 'react') return React
      throw new Error('unexpected module: ' + name)
    })
    events.push(['plugin', typeof plugin.apply, plugin.inject])
    const registrations = []
    const ctx = {
      effect: (fn) => { fn(); return () => {} },
      locale: { register: (ns) => { registrations.push(['locale', ns]); return () => {} } },
      slots: {
        inject: (name, factory) => { registrations.push(['inject', name]); factory(); return () => {} },
        register: (options) => { registrations.push(['register', options.name, options.id]); return () => {} },
      },
      contextMenus: {
        register: (options) => { registrations.push(['contextMenu', options.target, options.id]); return () => {} },
      },
    }
    plugin.apply(ctx)
    events.push(['registrations', registrations])
  },
}

vm.createContext(sandbox)
vm.runInContext(code, sandbox)

assert.equal(events[0][0], 'load')
assert.equal(events[0][1], 'dsh-session-zones')
assert.equal(events[1][0], 'plugin')
assert.equal(events[1][1], 'function')
assert.ok(Array.isArray(events[1][2]))
assert.ok(events[1][2].includes('uiSession.sessionStatus'), 'the Client injects the official Session status service')
const registrations = events[2][1]
assert.ok(registrations.some(row => row[0] === 'locale' && row[1] === 'dsh-session-zones'))
assert.ok(registrations.some(row => row[0] === 'inject' && row[1] === 'sidebar.footer.action'))
assert.ok(registrations.some(row => row[0] === 'register' && row[2] === 'session-zones'))
assert.ok(registrations.some(row => row[0] === 'inject' && row[1] === 'sidebar.workspaces'))
assert.ok(registrations.some(row => row[0] === 'register' && row[2] === 'session-zones-browser'))
assert.ok(registrations.some(row => row[0] === 'inject' && row[1] === 'shell.overlay'))
assert.ok(registrations.some(row => row[0] === 'register' && row[2] === 'session-zones.attention'))
assert.ok(registrations.some(row => row[0] === 'register' && row[2] === 'session-zones.help'))
assert.ok(registrations.some(row => row[0] === 'contextMenu' && row[2] === 'session-zones.move-menu'))
assert.ok(registrations.some(row => row[0] === 'contextMenu' && row[2] === 'session-zones.workspace-menu'))
assert.ok(registrations.some(row => row[0] === 'contextMenu' && row[1] === 'dsh-session-zone' && row[2] === 'session-zones.zone-menu'))
console.log('smoke-load ok:', JSON.stringify(registrations))

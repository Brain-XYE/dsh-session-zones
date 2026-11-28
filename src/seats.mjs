/**
 * Compatibility reader for the official Session-row seats.
 *
 * The official browser declares these seats, but a shadowing occupant cannot
 * render them through the slot renderer. Read the ledger entries directly and
 * mount each occupant with its inject face, exactly the way the shipped row
 * does. This is a deliberately narrow bridge: a missing or throwing entry only
 * loses that decoration, never the row.
 */

const EMPTY_SELECTION = Symbol('empty-seat-selection')
const SEAT_SLOTS = [
  'sidebar.session.row.leading',
  'sidebar.session.row.trailing',
  'sidebar.session.row.hover',
  'sidebar.workspaces.session.row.action',
]

function useSeatRevision(ctx) {
  const [revision, force] = useState(0)
  useEffect(() => {
    const disposers = []
    for (const name of SEAT_SLOTS) {
      try {
        disposers.push(ctx.slots.subscribe(name, () => force(value => value + 1)))
      } catch {
        // A slot name may not exist on an older host; ignore it.
      }
    }
    return () => {
      for (const dispose of disposers) {
        try { dispose() } catch { /* the slot may already be gone */ }
      }
    }
  }, [ctx])
  return revision
}

function readSeats(ctx, name) {
  try {
    const entries = ctx.slots.entries(name)
    if (!Array.isArray(entries)) return []
    return entries.map((entry, index) => {
      if (!entry || !entry.component) return null
      let face = null
      try {
        if (typeof entry.inject === 'function') face = entry.inject()
      } catch {
        face = null
      }
      let seatT = null
      try {
        if (entry.locale && ctx.locale && typeof ctx.locale.bind === 'function') {
          seatT = ctx.locale.bind(entry.locale)
        }
      } catch {
        seatT = null
      }
      const key = entry.id ?? entry.key ?? entry.options?.id ?? ('seat-' + index)
      return { key, component: entry.component, face, t: seatT }
    }).filter(Boolean)
  } catch {
    return []
  }
}

function bindSelectorHook(observable) {
  const subscribe = notify => observable.subscribe(notify)
  const getSnapshot = () => observable.getSnapshot()
  return function useSelector(selector, isEqual) {
    const selectorRef = useRef(selector)
    selectorRef.current = selector
    const equalRef = useRef(isEqual)
    equalRef.current = isEqual
    const cached = useRef(EMPTY_SELECTION)
    const getSelection = useCallback(() => {
      const next = selectorRef.current(getSnapshot())
      if (cached.current !== EMPTY_SELECTION
        && typeof equalRef.current === 'function'
        && equalRef.current(cached.current, next)) return cached.current
      cached.current = next
      return next
    }, [])
    return useSyncExternalStore(subscribe, getSelection)
  }
}

function bindOccupantFace(face) {
  const props = {}
  if (!face || typeof face !== 'object') return props
  for (const key of Object.keys(face)) {
    if (key === 'hooks' || key === 'keyedHooks') continue
    props[key] = face[key]
  }
  if (face.hooks && typeof face.hooks === 'object') {
    for (const [key, observable] of Object.entries(face.hooks)) {
      if (!observable || typeof observable.subscribe !== 'function' || typeof observable.getSnapshot !== 'function') continue
      props['use' + key.charAt(0).toUpperCase() + key.slice(1)] = bindSelectorHook(observable)
    }
  }
  return props
}

function SeatOccupant({ seat, ownerProps, standardProps }) {
  const bound = useMemo(() => bindOccupantFace(seat.face), [seat.face])
  return h(seat.component, Object.assign(
    {},
    standardProps || null,
    ownerProps,
    bound,
    seat.t ? { t: seat.t } : null,
  ))
}

class SeatBoundary extends React.Component {
  constructor(props) {
    super(props)
    this.state = { failed: false }
  }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  componentDidCatch(error) {
    console.warn('[session-zones] row seat occupant failed:', error)
  }

  render() {
    if (this.state.failed) return null
    return this.props.children
  }
}

function renderSeatList(seats, ownerProps, standardProps) {
  return seats.map((seat, index) => h(
    SeatBoundary,
    { key: seat.key + '-' + index },
    h(SeatOccupant, { seat, ownerProps, standardProps }),
  ))
}

function renderSeats(ctx, name, ownerProps, standardProps) {
  return renderSeatList(readSeats(ctx, name), ownerProps, standardProps)
}

function useStandardStatus(hook) {
  if (typeof hook !== 'function') return null
  return hook(snapshot => snapshot)
}

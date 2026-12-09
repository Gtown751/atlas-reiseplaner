import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Check,
  ChevronDown,
  Clock,
  Copy,
  ExternalLink,
  KeyRound,
  Map as MapIcon,
  MapPin,
  Minus,
  Plus,
  Route as RouteIcon,
  Search,
  Shuffle,
  Sparkles,
  Star,
  Users,
  X,
} from 'lucide-react'
import {
  computeRoute,
  distM,
  fetchExtra,
  findCity,
  isOpenAt,
  lib,
  loadGoogleMaps,
  onAuthFailure,
  searchNearby,
  searchText,
} from './geo'
import type { Extra, LatLng, Leg, Mode, Spot } from './geo'
import {
  CATS,
  DETOUR_TYPES,
  GROUPS,
  MODES,
  costLine,
  defaultStay,
  fmtDist,
  fmtDur,
  fmtTime,
  groupHint,
  ideasFor,
  priceLabel,
  todayStr,
} from './data'
import type { CatId, Group } from './data'

type Stop = Spot & { stay: number }
type Detour = Spot & { offM: number }

// Map drawing colours (the map canvas cannot read CSS variables).
const MAP_TEAL = '#0E6B5A'
const MAP_AMBER = '#C2410C'
const FALLBACK_CENTER: LatLng = { lat: 52.0302, lng: 8.5325 }
const KEY_STORE = 'atlas.key'
const STATE_STORE = 'atlas.v1'

function store(k: string, v?: string | null): string | null {
  try {
    if (v === undefined) return localStorage.getItem(k)
    if (v === null) localStorage.removeItem(k)
    else localStorage.setItem(k, v)
  } catch {
    return null
  }
  return null
}

function errText(e: unknown): string {
  const m = e instanceof Error ? e.message : String(e)
  if (/not (been )?(used|enabled)|SERVICE_DISABLED|has not been used/i.test(m))
    return 'Eine Google-Schnittstelle ist für deinen Schlüssel nicht freigeschaltet (Places API (New) oder Routes API). Details: ' + m
  if (/PERMISSION_DENIED|referer|referrer|API key/i.test(m))
    return 'Google hat die Anfrage abgelehnt. Prüfe die Einschränkungen deines Schlüssels. Details: ' + m
  return m
}

export default function AtlasApp() {
  const [mounted, setMounted] = useState(false)
  const [apiKey, setApiKey] = useState<string | null>(null)

  useEffect(() => {
    setApiKey(store(KEY_STORE))
    setMounted(true)
  }, [])

  if (!mounted) {
    return <div className="min-h-dvh bg-night" aria-busy="true" />
  }
  if (!apiKey) {
    return (
      <KeySetup
        onSave={(k) => {
          store(KEY_STORE, k)
          setApiKey(k)
        }}
      />
    )
  }
  return <Planner apiKey={apiKey} />
}

function KeySetup({ onSave, onCancel, current }: { onSave: (k: string) => void; onCancel?: () => void; current?: string }) {
  const [val, setVal] = useState(current ?? '')
  const origin = typeof window !== 'undefined' ? window.location.origin + window.location.pathname.replace(/[^/]*$/, '') : ''
  return (
    <div className="min-h-dvh bg-night text-white flex justify-center px-5 py-10">
      <form
        className="w-full max-w-lg flex flex-col gap-6"
        onSubmit={(e) => {
          e.preventDefault()
          if (val.trim()) onSave(val.trim())
        }}
      >
        <div>
          <p className="text-xs font-semibold tracking-widest text-mint">ATLAS</p>
          <h1 className="font-display text-3xl font-bold leading-tight mt-1">Google-Maps-Schlüssel eintragen</h1>
          <p className="text-white/75 mt-2">
            ATLAS holt Karte, Orte, Öffnungszeiten und Routen live von Google. Dafür brauchst du einen eigenen Schlüssel. Er bleibt nur in diesem Browser gespeichert.
          </p>
        </div>
        <label className="flex flex-col gap-2">
          <span className="text-sm font-semibold">API-Schlüssel</span>
          <input
            value={val}
            onChange={(e) => setVal(e.target.value)}
            placeholder="AIza…"
            autoComplete="off"
            spellCheck={false}
            className="h-12 rounded-xl bg-night-2 border border-line-dark px-4 text-base text-white outline-none focus:border-mint"
          />
        </label>
        <div className="flex gap-3">
          <button type="submit" className="h-12 flex-1 rounded-full bg-mint text-mint-ink font-semibold">
            Speichern und starten
          </button>
          {onCancel && (
            <button type="button" onClick={onCancel} className="h-12 px-5 rounded-full border border-line-dark">
              Abbrechen
            </button>
          )}
        </div>
        <ol className="list-decimal pl-5 flex flex-col gap-2 text-sm text-white/80">
          <li>
            In der <a className="underline text-mint" href="https://console.cloud.google.com/google/maps-apis/overview" target="_blank" rel="noreferrer">Google Cloud Console</a> ein Projekt mit Abrechnungskonto anlegen.
          </li>
          <li>Diese drei Schnittstellen aktivieren: Maps JavaScript API, Places API (New), Routes API.</li>
          <li>
            Unter „Anmeldedaten“ einen API-Schlüssel erstellen. Bei „Websites“ diese Adresse eintragen:
            <code className="block mt-1 rounded bg-night-2 px-2 py-1 text-mint break-all">{origin}*</code>
          </li>
          <li>Schlüssel oben einfügen.</li>
        </ol>
      </form>
    </div>
  )
}

function Planner({ apiKey }: { apiKey: string }) {
  const saved = useMemo(() => {
    try {
      return JSON.parse(store(STATE_STORE) ?? 'null') as Record<string, any> | null
    } catch {
      return null
    }
  }, [])

  const [ready, setReady] = useState(false)
  const [fatal, setFatal] = useState<string | null>(null)
  const [authBad, setAuthBad] = useState(false)
  const [editKey, setEditKey] = useState(false)

  const [cityInput, setCityInput] = useState<string>(saved?.cityName ?? 'Bielefeld')
  const [cityName, setCityName] = useState<string>(saved?.cityName ?? '')
  const [center, setCenter] = useState<LatLng | null>(saved?.center ?? null)
  const [persons, setPersons] = useState<number>(saved?.persons ?? 2)
  const [group, setGroup] = useState<Group>(saved?.group ?? 'paar')
  const [mode, setMode] = useState<Mode>(saved?.mode ?? 'WALKING')
  const [day, setDay] = useState<string>(saved?.day && saved.day >= todayStr() ? saved.day : todayStr())
  const [time, setTime] = useState<string>(saved?.time ?? '10:00')
  const [showTrip, setShowTrip] = useState(false)

  const [cat, setCat] = useState<CatId>('erleben')
  const [idea, setIdea] = useState<string>('')
  const [openNow, setOpenNow] = useState(false)
  const [results, setResults] = useState<Spot[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [expanded, setExpanded] = useState<string | null>(null)
  const [extras, setExtras] = useState<Record<string, Extra | 'none'>>({})
  const [selected, setSelected] = useState<string | null>(null)

  const [stops, setStops] = useState<Stop[]>(saved?.stops ?? [])
  const [legs, setLegs] = useState<Leg[]>([])
  const [path, setPath] = useState<LatLng[]>([])
  const [routeBusy, setRouteBusy] = useState(false)
  const [routeError, setRouteError] = useState<string | null>(null)
  const [detours, setDetours] = useState<Detour[] | null>(null)
  const [detourBusy, setDetourBusy] = useState(false)
  const [view, setView] = useState<'entdecken' | 'route'>('entdecken')
  const [showMap, setShowMap] = useState(false)
  const [copied, setCopied] = useState(false)

  const mapDiv = useRef<HTMLDivElement | null>(null)
  const mapRef = useRef<any>(null)
  const markersRef = useRef<any[]>([])
  const linesRef = useRef<any[]>([])
  const routesRef = useRef<any[]>([])

  const depart = useMemo(() => new Date(`${day}T${time || '10:00'}`), [day, time])
  const ideas = useMemo(() => ideasFor(group, persons), [group, persons])
  const activeIdea = idea && ideas.includes(idea) ? idea : ideas[0]
  const stopIds = useMemo(() => new Set(stops.map((s) => s.id)), [stops])

  // Load Google Maps
  useEffect(() => {
    const off = onAuthFailure(() => setAuthBad(true))
    loadGoogleMaps(apiKey)
      .then(() => setReady(true))
      .catch((e) => setFatal(errText(e)))
    return () => off()
  }, [apiKey])

  // Create the map once
  useEffect(() => {
    if (!ready || !mapDiv.current || mapRef.current) return
    let cancelled = false
    ;(async () => {
      try {
        const { Map } = await lib('maps')
        await lib('marker')
        if (cancelled || !mapDiv.current) return
        mapRef.current = new Map(mapDiv.current, {
          center: center ?? FALLBACK_CENTER,
          zoom: 13,
          mapId: 'DEMO_MAP_ID',
          disableDefaultUI: true,
          zoomControl: true,
          clickableIcons: false,
          gestureHandling: 'greedy',
        })
        drawMarkers()
        drawLines()
      } catch (e) {
        setFatal(errText(e))
      }
    })()
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready])

  // Remember the plan
  useEffect(() => {
    store(STATE_STORE, JSON.stringify({ cityName, center, persons, group, mode, day, time, stops }))
  }, [cityName, center, persons, group, mode, day, time, stops])

  const runSearch = useCallback(
    async (c: LatLng | null = center) => {
      if (!ready || !c) return
      const catDef = CATS.find((x) => x.id === cat)!
      const q = cat === 'erleben' ? activeIdea : catDef.query(group, persons)
      const where = cityName || cityInput
      setBusy(true)
      setError(null)
      try {
        const list = await searchText(`${q} in ${where}`, c, { openNow })
        setResults(list)
        setExpanded(null)
      } catch (e) {
        setError(errText(e))
        setResults([])
      } finally {
        setBusy(false)
      }
    },
    [ready, center, cat, activeIdea, group, persons, cityName, cityInput, openNow],
  )

  // Search whenever the filters change
  useEffect(() => {
    if (ready && center) void runSearch(center)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, center, cat, activeIdea, openNow, group, persons >= 6])

  async function chooseCity(e?: React.FormEvent) {
    e?.preventDefault()
    if (!ready || !cityInput.trim()) return
    setBusy(true)
    setError(null)
    try {
      const c = await findCity(cityInput.trim())
      if (!c) {
        setError(`„${cityInput}“ wurde nicht gefunden.`)
        setBusy(false)
        return
      }
      setCityName(c.name)
      setCityInput(c.name)
      if (center && distM(center, c.center) > 30000 && stops.length) setStops([])
      setCenter(c.center)
      setBusy(false)
      mapRef.current?.panTo(c.center)
      mapRef.current?.setZoom(13)
    } catch (err) {
      setError(errText(err))
      setBusy(false)
    }
  }

  // First start: look up the city that is already in the field
  useEffect(() => {
    if (ready && !center && cityInput.trim()) void chooseCity()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready])

  // Compute the route when stops, mode or start time change
  const routeKey = JSON.stringify([
    stops.map((s) => s.id),
    mode,
    mode === 'TRANSIT' ? [depart.getTime(), stops.map((s) => s.stay)] : 0,
  ])
  useEffect(() => {
    if (!ready) return
    if (stops.length < 2) {
      setLegs([])
      setPath([])
      routesRef.current = []
      drawLines()
      return
    }
    let cancelled = false
    const t = setTimeout(async () => {
      setRouteBusy(true)
      setRouteError(null)
      try {
        const r = await computeRoute(stops, mode, depart)
        if (cancelled) return
        setLegs(r.legs)
        setPath(r.path)
        routesRef.current = r.routes
        drawLines()
      } catch (e) {
        if (cancelled) return
        setRouteError(errText(e))
        setLegs([])
        setPath([])
        routesRef.current = []
        drawLines()
      } finally {
        if (!cancelled) setRouteBusy(false)
      }
    }, 350)
    return () => {
      cancelled = true
      clearTimeout(t)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, routeKey])

  function drawLines() {
    const map = mapRef.current
    linesRef.current.forEach((l) => l.setMap(null))
    linesRef.current = []
    if (!map) return
    for (const r of routesRef.current) {
      try {
        const lines = r.createPolylines()
        lines.forEach((l: any) => {
          l.setOptions({ strokeColor: MAP_TEAL, strokeWeight: 5, strokeOpacity: 0.85 })
          l.setMap(map)
          linesRef.current.push(l)
        })
      } catch {
        // route without drawable path
      }
    }
  }

  function badge(text: string, color: string, size = 30) {
    const el = document.createElement('div')
    el.textContent = text
    el.style.cssText = `width:${size}px;height:${size}px;border-radius:50%;background:${color};color:#fff;font:600 13px Inter,system-ui,sans-serif;display:flex;align-items:center;justify-content:center;border:3px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,.3)`
    return el
  }

  function drawMarkers() {
    const map = mapRef.current
    const g = window.google
    if (!map || !g?.maps?.marker?.AdvancedMarkerElement) return
    markersRef.current.forEach((m) => (m.map = null))
    markersRef.current = []
    const { AdvancedMarkerElement } = g.maps.marker
    const add = (s: Spot, el: HTMLElement, z: number, onClick: () => void) => {
      const m = new AdvancedMarkerElement({ map, position: { lat: s.lat, lng: s.lng }, content: el, title: s.name, zIndex: z, gmpClickable: true })
      m.addEventListener?.('gmp-click', onClick)
      markersRef.current.push(m)
    }
    if (view === 'entdecken') {
      results.forEach((s) => {
        if (stopIds.has(s.id)) return
        add(s, badge('', MAP_AMBER, s.id === selected ? 26 : 18), 1, () => {
          setSelected(s.id)
          document.getElementById('spot-' + s.id)?.scrollIntoView({ behavior: 'smooth', block: 'center' })
        })
      })
    } else if (detours) {
      detours.forEach((s) => add(s, badge('+', MAP_AMBER, 24), 1, () => setSelected(s.id)))
    }
    stops.forEach((s, i) => add(s, badge(String(i + 1), MAP_TEAL), 10, () => setView('route')))
  }

  useEffect(() => {
    drawMarkers()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [results, stops, view, detours, selected, ready])

  // Frame what matters on the map
  useEffect(() => {
    const map = mapRef.current
    const g = window.google
    if (!map || !g) return
    const pts: LatLng[] = view === 'route' ? (path.length ? path : stops) : [...results, ...stops]
    if (!pts.length) return
    const b = new g.maps.LatLngBounds()
    pts.forEach((p) => b.extend({ lat: p.lat, lng: p.lng }))
    map.fitBounds(b, 48)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [results, path, view, ready])

  function toggleStop(s: Spot) {
    if (stopIds.has(s.id)) setStops((l) => l.filter((x) => x.id !== s.id))
    else setStops((l) => [...l, { ...s, stay: defaultStay(s.type) }])
  }

  function moveStop(i: number, d: -1 | 1) {
    setStops((l) => {
      const j = i + d
      if (j < 0 || j >= l.length) return l
      const n = [...l]
      ;[n[i], n[j]] = [n[j], n[i]]
      return n
    })
  }

  function setStay(i: number, d: number) {
    setStops((l) => l.map((s, k) => (k === i ? { ...s, stay: Math.max(15, Math.min(480, s.stay + d)) } : s)))
  }

  async function optimize() {
    if (stops.length < 4) return
    setRouteBusy(true)
    setRouteError(null)
    try {
      const r = await computeRoute(stops, mode === 'TRANSIT' ? 'WALKING' : mode, depart, true)
      if (r.order?.length) {
        const mid = stops.slice(1, -1)
        setStops([stops[0], ...r.order.map((i) => mid[i]), stops[stops.length - 1]])
      }
    } catch (e) {
      setRouteError(errText(e))
    } finally {
      setRouteBusy(false)
    }
  }

  async function findDetours() {
    if (path.length < 2) return
    setDetourBusy(true)
    setRouteError(null)
    try {
      // sample points along the route
      const cum = [0]
      for (let i = 1; i < path.length; i++) cum.push(cum[i - 1] + distM(path[i - 1], path[i]))
      const total = cum[cum.length - 1]
      const fracs = total > 3000 ? [0.15, 0.4, 0.65, 0.9] : [0.3, 0.75]
      const pts = fracs.map((f) => path[Math.max(0, cum.findIndex((c) => c >= f * total))])
      const radius = mode === 'WALKING' ? 300 : mode === 'BICYCLING' ? 600 : 1000
      const lists = await Promise.all(pts.map((p) => searchNearby(p, radius, DETOUR_TYPES, 5)))
      const step = Math.max(1, Math.floor(path.length / 400))
      const thin = path.filter((_, i) => i % step === 0)
      const seen = new Set(stops.map((s) => s.id))
      const out: Detour[] = []
      for (const s of lists.flat()) {
        if (seen.has(s.id)) continue
        seen.add(s.id)
        const offM = Math.min(...thin.map((p) => distM(p, s)))
        out.push({ ...s, offM })
      }
      out.sort((a, b) => a.offM - b.offM)
      setDetours(out.slice(0, 10))
    } catch (e) {
      setRouteError(errText(e))
    } finally {
      setDetourBusy(false)
    }
  }

  function insertDetour(s: Detour) {
    setStops((l) => {
      let best = l.length
      let cost = Infinity
      for (let i = 0; i < l.length - 1; i++) {
        const c = distM(l[i], s) + distM(s, l[i + 1]) - distM(l[i], l[i + 1])
        if (c < cost) {
          cost = c
          best = i + 1
        }
      }
      const n = [...l]
      n.splice(best, 0, { ...s, stay: defaultStay(s.type) })
      return n
    })
    setDetours((d) => d?.filter((x) => x.id !== s.id) ?? null)
  }

  async function toggleDetails(s: Spot) {
    if (expanded === s.id) return setExpanded(null)
    setExpanded(s.id)
    if (!extras[s.id]) {
      try {
        const x = await fetchExtra(s.id)
        setExtras((m) => ({ ...m, [s.id]: x }))
      } catch {
        setExtras((m) => ({ ...m, [s.id]: 'none' }))
      }
    }
  }

  // Timeline
  const schedule = useMemo(() => {
    const rows: { arr: Date; dep: Date }[] = []
    let t = depart.getTime()
    for (let i = 0; i < stops.length; i++) {
      if (i > 0) t += (legs[i - 1]?.durationMin ?? 0) * 60000
      const arr = new Date(t)
      t += stops[i].stay * 60000
      rows.push({ arr, dep: new Date(t) })
    }
    return rows
  }, [stops, legs, depart])

  const travelMin = legs.reduce((a, l) => a + l.durationMin, 0)
  const travelM = legs.reduce((a, l) => a + l.distanceM, 0)
  const modeDef = MODES.find((m) => m.id === mode)!
  const hint = groupHint(group, persons)
  const groupLabel = GROUPS.find((g) => g.id === group)!.label
  const dayLabel = depart.toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'numeric' })

  const mapsLink = useMemo(() => {
    if (stops.length < 2) return null
    const tm = { WALKING: 'walking', BICYCLING: 'bicycling', TRANSIT: 'transit', DRIVING: 'driving' }[mode]
    const enc = encodeURIComponent
    const a = stops[0]
    const z = stops[stops.length - 1]
    const mid = stops.slice(1, -1).slice(0, 8)
    let u = `https://www.google.com/maps/dir/?api=1&travelmode=${tm}&origin=${enc(a.name)}&origin_place_id=${enc(a.id)}&destination=${enc(z.name)}&destination_place_id=${enc(z.id)}`
    if (mid.length) u += `&waypoints=${enc(mid.map((s) => s.name).join('|'))}&waypoint_place_ids=${enc(mid.map((s) => s.id).join('|'))}`
    return u
  }, [stops, mode])

  async function copyPlan() {
    const lines = [
      `ATLAS · ${cityName || cityInput} · ${dayLabel} · ${persons} ${persons === 1 ? 'Person' : 'Personen'} · ${modeDef.label}`,
      ...stops.map((s, i) => `${fmtTime(schedule[i].arr)}–${fmtTime(schedule[i].dep)}  ${i + 1}. ${s.name}${s.address ? ' (' + s.address + ')' : ''}`),
    ]
    if (mapsLink) lines.push('', mapsLink)
    try {
      await navigator.clipboard.writeText(lines.join('\n'))
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      setCopied(false)
    }
  }

  if (editKey || authBad) {
    return (
      <div>
        {authBad && (
          <p role="alert" className="bg-danger text-white px-5 py-3 text-sm">
            Google hat den Schlüssel abgelehnt. Prüfe, ob Abrechnung, die drei Schnittstellen und die Website-Adresse freigegeben sind.
          </p>
        )}
        <KeySetup
          current={apiKey}
          onCancel={authBad ? undefined : () => setEditKey(false)}
          onSave={(k) => {
            store(KEY_STORE, k)
            window.location.reload()
          }}
        />
      </div>
    )
  }

  const mapHeight = view === 'route' ? 'h-[36vh]' : showMap ? 'h-[42vh]' : 'h-0'

  return (
    <div className="min-h-dvh bg-ground text-ink lg:grid lg:grid-cols-[minmax(380px,480px)_1fr] lg:h-dvh">
      {/* Map: top on phones, right column on desktop */}
      <div className={`relative ${mapHeight} transition-[height] duration-300 lg:h-dvh lg:order-2 lg:sticky lg:top-0 overflow-hidden`}>
        <div ref={mapDiv} className="absolute inset-0 bg-ground" aria-label="Karte" role="region" />
        {!ready && !fatal && (
          <div className="absolute inset-0 hidden lg:flex items-center justify-center text-ink-soft text-sm">Karte lädt …</div>
        )}
      </div>

      <div className="flex flex-col lg:order-1 lg:h-dvh lg:overflow-y-auto">
        <header className="bg-night text-white px-5 pt-6 pb-5 flex flex-col gap-4">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold tracking-widest text-mint">ATLAS</p>
            <button
              type="button"
              onClick={() => setEditKey(true)}
              aria-label="Google-Schlüssel ändern"
              className="h-10 w-10 rounded-full flex items-center justify-center text-white/70 hover:text-white"
            >
              <KeyRound size={18} />
            </button>
          </div>
          <h1 className="font-display text-[28px] leading-[1.1] font-bold text-balance">
            Was willst du {cityName ? `in ${cityName} ` : ''}erleben?
          </h1>
          <form onSubmit={chooseCity} className="flex gap-2">
            <label className="flex-1 flex items-center gap-2 h-12 px-4 rounded-xl bg-night-2">
              <Search size={18} className="text-white/60 shrink-0" aria-hidden />
              <input
                value={cityInput}
                onChange={(e) => setCityInput(e.target.value)}
                placeholder="Stadt eingeben"
                aria-label="Stadt"
                className="w-full bg-transparent outline-none text-base text-white placeholder:text-white/50"
              />
            </label>
            <button type="submit" disabled={!ready} className="h-12 px-5 rounded-xl bg-mint text-mint-ink font-semibold disabled:opacity-50">
              Los
            </button>
          </form>

          <button
            type="button"
            onClick={() => setShowTrip((v) => !v)}
            aria-expanded={showTrip}
            className="flex items-center justify-between gap-3 rounded-xl border border-line-dark px-4 py-3 text-left text-sm"
          >
            <span className="flex items-center gap-2 min-w-0">
              <Users size={16} className="text-mint shrink-0" aria-hidden />
              <span className="truncate">
                {persons} {persons === 1 ? 'Person' : 'Personen'} · {groupLabel} · {dayLabel} ab {time} · {modeDef.label}
              </span>
            </span>
            <ChevronDown size={18} className={`shrink-0 transition-transform ${showTrip ? 'rotate-180' : ''}`} aria-hidden />
          </button>

          {showTrip && (
            <div className="flex flex-col gap-4 rounded-xl bg-night-2 p-4">
              <div className="flex items-center justify-between gap-3">
                <span className="text-sm font-semibold">Personen</span>
                <div className="flex items-center gap-2">
                  <button type="button" aria-label="Eine Person weniger" onClick={() => setPersons((p) => Math.max(1, p - 1))} className="h-11 w-11 rounded-full border border-line-dark flex items-center justify-center">
                    <Minus size={16} />
                  </button>
                  <span className="w-8 text-center font-display text-xl font-bold" aria-live="polite">{persons}</span>
                  <button type="button" aria-label="Eine Person mehr" onClick={() => setPersons((p) => Math.min(30, p + 1))} className="h-11 w-11 rounded-full border border-line-dark flex items-center justify-center">
                    <Plus size={16} />
                  </button>
                </div>
              </div>
              <div className="flex flex-col gap-2">
                <span className="text-sm font-semibold">Wer kommt mit?</span>
                <div className="flex flex-wrap gap-2">
                  {GROUPS.map((g) => (
                    <button
                      key={g.id}
                      type="button"
                      aria-pressed={group === g.id}
                      onClick={() => {
                        setGroup(g.id)
                        if (g.id === 'allein') setPersons(1)
                        else if (g.id === 'paar') setPersons(2)
                        else if (persons < 3) setPersons(4)
                      }}
                      className={`h-10 px-4 rounded-full text-sm ${group === g.id ? 'bg-mint text-mint-ink font-semibold' : 'border border-line-dark text-white/85'}`}
                    >
                      {g.label}
                    </button>
                  ))}
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <label className="flex flex-col gap-1 text-sm font-semibold">
                  Tag
                  <input type="date" value={day} min={todayStr()} onChange={(e) => setDay(e.target.value)} className="h-11 rounded-lg bg-night px-3 text-base font-normal text-white [color-scheme:dark]" />
                </label>
                <label className="flex flex-col gap-1 text-sm font-semibold">
                  Start
                  <input type="time" value={time} onChange={(e) => setTime(e.target.value)} className="h-11 rounded-lg bg-night px-3 text-base font-normal text-white [color-scheme:dark]" />
                </label>
              </div>
              <ModePicker mode={mode} setMode={setMode} dark />
            </div>
          )}
        </header>

        {fatal && (
          <p role="alert" className="m-4 rounded-xl bg-danger-soft text-danger p-4 text-sm">
            {fatal}
          </p>
        )}

        {view === 'entdecken' ? (
          <main className="flex-1 flex flex-col gap-4 px-4 pt-5 pb-28">
            {error && (
              <p role="alert" className="rounded-xl bg-danger-soft text-danger p-4 text-sm">{error}</p>
            )}
            {!center ? (
              <div className="rounded-2xl bg-white p-6 text-center flex flex-col gap-2 items-center">
                <MapPin className="text-teal" aria-hidden />
                <p className="font-display text-lg font-bold">Wohin geht’s?</p>
                <p className="text-ink-soft text-sm">Gib oben eine Stadt ein und tippe auf „Los“. Dann bekommst du Vorschläge.</p>
              </div>
            ) : (
              <>
                <div className="flex gap-2 overflow-x-auto pb-1 -mx-4 px-4 [scrollbar-width:none]">
                  {CATS.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      aria-pressed={cat === c.id}
                      onClick={() => setCat(c.id)}
                      className={`h-10 px-4 rounded-full text-sm whitespace-nowrap shrink-0 ${cat === c.id ? 'bg-teal text-white font-semibold' : 'bg-white border border-line text-ink'}`}
                    >
                      {c.label}
                    </button>
                  ))}
                  <button
                    type="button"
                    aria-pressed={openNow}
                    onClick={() => setOpenNow((v) => !v)}
                    className={`h-10 px-4 rounded-full text-sm whitespace-nowrap shrink-0 border ${openNow ? 'bg-warn text-white border-warn font-semibold' : 'border-warn text-warn bg-white'}`}
                  >
                    Jetzt geöffnet
                  </button>
                </div>

                {cat === 'erleben' && (
                  <section className="rounded-2xl bg-white p-4 flex flex-col gap-3 border border-line">
                    <h2 className="flex items-center gap-2 font-display font-bold">
                      <Sparkles size={18} className="text-warn" aria-hidden />
                      Ideen für {persons} {persons === 1 ? 'Person' : 'Personen'} · {groupLabel}
                    </h2>
                    <div className="flex flex-wrap gap-2">
                      {ideas.map((i) => (
                        <button
                          key={i}
                          type="button"
                          aria-pressed={activeIdea === i}
                          onClick={() => setIdea(i)}
                          className={`h-9 px-3 rounded-full text-sm ${activeIdea === i ? 'bg-night text-white font-semibold' : 'bg-ground text-ink'}`}
                        >
                          {i}
                        </button>
                      ))}
                    </div>
                    {hint && <p className="text-xs text-ink-soft">{hint}</p>}
                  </section>
                )}

                <div className="flex items-center justify-between">
                  <h2 className="font-display text-lg font-bold">
                    {cat === 'erleben' ? activeIdea : CATS.find((c) => c.id === cat)!.label} in der Nähe
                  </h2>
                  <button type="button" onClick={() => setShowMap((v) => !v)} className="lg:hidden h-10 px-3 rounded-full text-sm font-semibold text-teal flex items-center gap-1">
                    <MapIcon size={16} aria-hidden /> {showMap ? 'Karte zu' : 'Auf Karte'}
                  </button>
                </div>

                {busy && !results.length && (
                  <div className="flex flex-col gap-3" aria-label="Lädt">
                    {[0, 1, 2].map((i) => (
                      <div key={i} className="h-[104px] rounded-2xl bg-white animate-pulse" />
                    ))}
                  </div>
                )}

                {!busy && !error && !results.length && (
                  <p className="rounded-2xl bg-white p-5 text-sm text-ink-soft">Dazu hat Google hier nichts gefunden. Probier eine andere Idee oder Kategorie.</p>
                )}

                <ul className={`flex flex-col gap-3 ${busy ? 'opacity-60' : ''}`}>
                  {results.map((s) => (
                    <SpotCard
                      key={s.id}
                      s={s}
                      persons={persons}
                      inRoute={stopIds.has(s.id)}
                      selected={selected === s.id}
                      expanded={expanded === s.id}
                      extra={extras[s.id]}
                      onToggle={() => toggleStop(s)}
                      onDetails={() => toggleDetails(s)}
                    />
                  ))}
                </ul>
              </>
            )}

            {stops.length > 0 && (
              <div className="fixed lg:sticky left-4 right-4 bottom-4 lg:left-auto lg:right-auto lg:mt-auto z-10 h-16 rounded-full bg-night text-white flex items-center justify-between pl-5 pr-2 shadow-xl">
                <div className="min-w-0">
                  <div className="font-semibold text-sm">
                    {stops.length} {stops.length === 1 ? 'Stopp' : 'Stopps'} geplant
                  </div>
                  <div className="text-xs text-white/70 truncate">
                    {modeDef.label}
                    {legs.length ? ` · ${fmtDur(travelMin)} unterwegs` : ''}
                  </div>
                </div>
                <button type="button" onClick={() => setView('route')} className="h-12 px-5 rounded-full bg-mint text-mint-ink font-semibold text-sm">
                  Route ansehen
                </button>
              </div>
            )}
          </main>
        ) : (
          <main className="flex-1 flex flex-col gap-4 px-4 pt-5 pb-10">
            <div className="flex items-center justify-between gap-3">
              <button type="button" onClick={() => setView('entdecken')} className="h-10 pr-3 flex items-center gap-1 text-sm font-semibold text-teal">
                <ArrowLeft size={18} aria-hidden /> Entdecken
              </button>
              {routeBusy && <span className="text-xs text-ink-soft">Route wird berechnet …</span>}
            </div>
            <div>
              <h2 className="font-display text-2xl font-bold">Deine Route</h2>
              <p className="text-sm text-ink-soft mt-1">
                {dayLabel} ab {time} · {persons} {persons === 1 ? 'Person' : 'Personen'}
                {legs.length ? ` · ${fmtDur(travelMin)} ${modeDef.verb} · ${fmtDist(travelM)}` : ''}
                {schedule.length ? ` · Ende ca. ${fmtTime(schedule[schedule.length - 1].dep)}` : ''}
              </p>
            </div>
            <ModePicker mode={mode} setMode={setMode} />

            {routeError && <p role="alert" className="rounded-xl bg-danger-soft text-danger p-4 text-sm">{routeError}</p>}

            {stops.length === 0 && (
              <p className="rounded-2xl bg-white p-5 text-sm text-ink-soft">Noch keine Stopps. Geh zurück zu „Entdecken“ und tippe bei Orten auf „+ Route“.</p>
            )}
            {stops.length === 1 && (
              <p className="rounded-2xl bg-white p-4 text-sm text-ink-soft">Füge mindestens einen zweiten Ort hinzu, dann rechnet ATLAS die Wege aus.</p>
            )}

            <ol className="flex flex-col">
              {stops.map((s, i) => {
                const atArr = isOpenAt(s.periods, schedule[i].arr)
                const atDep = isOpenAt(s.periods, new Date(schedule[i].dep.getTime() - 60000))
                const status =
                  atArr === undefined
                    ? { t: 'Öffnungszeiten unbekannt', c: 'text-ink-soft' }
                    : !atArr
                      ? { t: `Um ${fmtTime(schedule[i].arr)} geschlossen`, c: 'text-danger font-semibold' }
                      : atDep === false
                        ? { t: 'Schließt während deines Besuchs', c: 'text-warn font-semibold' }
                        : { t: 'Geöffnet bei deinem Besuch', c: 'text-teal font-semibold' }
                return (
                  <li key={s.id} className="flex flex-col">
                    <div className="rounded-2xl bg-white p-3 shadow-sm flex gap-3">
                      <div className="h-8 w-8 rounded-full bg-teal text-white font-semibold text-sm flex items-center justify-center shrink-0">{i + 1}</div>
                      <div className="flex-1 min-w-0 flex flex-col gap-1">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="font-semibold leading-tight hyphens-auto [overflow-wrap:anywhere]">{s.name}</div>
                            <div className="text-xs text-ink-soft whitespace-nowrap">
                              {fmtTime(schedule[i].arr)}–{fmtTime(schedule[i].dep)} Uhr
                            </div>
                          </div>
                          <div className="flex shrink-0">
                            <IconBtn label="Nach oben" onClick={() => moveStop(i, -1)} disabled={i === 0}><ArrowUp size={16} /></IconBtn>
                            <IconBtn label="Nach unten" onClick={() => moveStop(i, 1)} disabled={i === stops.length - 1}><ArrowDown size={16} /></IconBtn>
                            <IconBtn label={`${s.name} entfernen`} onClick={() => toggleStop(s)}><X size={16} /></IconBtn>
                          </div>
                        </div>
                        <div className={`text-xs ${status.c}`}>{status.t}</div>
                        <div className="flex items-center gap-2 text-xs text-ink-soft">
                          <Clock size={14} aria-hidden />
                          <span>Aufenthalt</span>
                          <IconBtn small label="15 Minuten weniger" onClick={() => setStay(i, -15)}><Minus size={14} /></IconBtn>
                          <span className="font-semibold text-ink min-w-16 px-1 text-center whitespace-nowrap">{fmtDur(s.stay)}</span>
                          <IconBtn small label="15 Minuten mehr" onClick={() => setStay(i, 15)}><Plus size={14} /></IconBtn>
                        </div>
                        {costLine(s, persons) && <div className="text-xs text-ink-soft">{costLine(s, persons)}</div>}
                      </div>
                    </div>
                    {i < stops.length - 1 && (
                      <div className="ml-4 border-l-2 border-dashed border-line pl-6 py-2 text-xs text-ink-soft">
                        {legs[i] ? `${fmtDur(legs[i].durationMin)} ${modeDef.verb} · ${fmtDist(legs[i].distanceM)}` : routeBusy ? 'wird berechnet …' : '–'}
                      </div>
                    )}
                  </li>
                )
              })}
            </ol>

            {stops.length >= 2 && (
              <div className="flex flex-wrap gap-2">
                {mapsLink && (
                  <a href={mapsLink} target="_blank" rel="noreferrer" className="h-12 px-5 rounded-full bg-teal text-white font-semibold text-sm flex items-center gap-2 no-underline">
                    <ExternalLink size={16} aria-hidden /> In Google Maps öffnen
                  </a>
                )}
                <button type="button" onClick={copyPlan} className="h-12 px-4 rounded-full border border-teal text-teal font-semibold text-sm flex items-center gap-2 bg-white">
                  {copied ? <Check size={16} aria-hidden /> : <Copy size={16} aria-hidden />} {copied ? 'Kopiert' : 'Plan kopieren'}
                </button>
                {stops.length >= 4 && (
                  <button type="button" onClick={optimize} disabled={routeBusy} className="h-12 px-4 rounded-full border border-teal text-teal font-semibold text-sm flex items-center gap-2 bg-white disabled:opacity-50">
                    <Shuffle size={16} aria-hidden /> Reihenfolge optimieren
                  </button>
                )}
              </div>
            )}
            {stops.length > 9 && <p className="text-xs text-ink-soft">Google Maps übernimmt höchstens 10 Stopps, die übrigen fehlen dort im Link.</p>}

            {stops.length >= 2 && (
              <section className="rounded-2xl bg-white p-4 flex flex-col gap-3 border border-line">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-display font-bold flex items-center gap-2"><RouteIcon size={18} className="text-warn" aria-hidden /> Abstecher unterwegs</h3>
                  <button type="button" onClick={findDetours} disabled={detourBusy || !path.length} className="h-10 px-4 rounded-full bg-night text-white text-sm font-semibold whitespace-nowrap shrink-0 disabled:opacity-50">
                    {detourBusy ? 'Suche …' : detours ? 'Neu suchen' : 'Abstecher suchen'}
                  </button>
                </div>
                <p className="text-xs text-ink-soft">Cafés, Eis, Parks und Sehenswertes direkt an deinem Weg.</p>
                {detours && !detours.length && <p className="text-sm text-ink-soft">Nichts Passendes nah an der Route gefunden.</p>}
                {detours && detours.length > 0 && (
                  <ul className="flex flex-col divide-y divide-line">
                    {detours.map((d) => (
                      <li key={d.id} className={`flex items-center gap-3 py-2 ${selected === d.id ? 'bg-teal-soft rounded-lg px-2' : ''}`}>
                        <div className="flex-1 min-w-0">
                          <div className="font-semibold text-sm truncate">{d.name}</div>
                          <div className="text-xs text-ink-soft truncate">
                            {d.type ?? 'Ort'} · {fmtDist(d.offM)} vom Weg
                            {d.rating ? ` · ${d.rating.toLocaleString('de-DE')} ★` : ''}
                          </div>
                        </div>
                        <button type="button" onClick={() => insertDetour(d)} className="h-10 px-3 rounded-full bg-teal text-white text-sm font-semibold shrink-0">
                          + Einbauen
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            )}
            <p className="text-[13px] text-ink-soft">Wege, Öffnungszeiten und Orte kommen live von Google und können abweichen.</p>
          </main>
        )}
      </div>
    </div>
  )
}

function IconBtn({ label, onClick, disabled, small, children }: { label: string; onClick: () => void; disabled?: boolean; small?: boolean; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      disabled={disabled}
      className={`${small ? 'h-8 w-8' : 'h-10 w-10'} rounded-full flex items-center justify-center text-ink-soft hover:bg-ground disabled:opacity-30`}
    >
      {children}
    </button>
  )
}

function ModePicker({ mode, setMode, dark }: { mode: Mode; setMode: (m: Mode) => void; dark?: boolean }) {
  return (
    <div role="group" aria-label="Fortbewegung" className={`grid grid-cols-4 gap-1 p-1 rounded-xl ${dark ? 'bg-night' : 'bg-white border border-line'}`}>
      {MODES.map((m) => (
        <button
          key={m.id}
          type="button"
          aria-pressed={mode === m.id}
          onClick={() => setMode(m.id)}
          className={`h-10 rounded-lg text-sm ${
            mode === m.id
              ? dark
                ? 'bg-mint text-mint-ink font-semibold'
                : 'bg-teal text-white font-semibold'
              : dark
                ? 'text-white/80'
                : 'text-ink-soft'
          }`}
        >
          {m.label}
        </button>
      ))}
    </div>
  )
}

function SpotCard({
  s,
  persons,
  inRoute,
  selected,
  expanded,
  extra,
  onToggle,
  onDetails,
}: {
  s: Spot
  persons: number
  inRoute: boolean
  selected: boolean
  expanded: boolean
  extra?: Extra | 'none'
  onToggle: () => void
  onDetails: () => void
}) {
  const open = isOpenAt(s.periods, new Date())
  const price = priceLabel(s)
  const cost = costLine(s, persons)
  const [imgOk, setImgOk] = useState(true)
  return (
    <li id={'spot-' + s.id} className={`rounded-2xl bg-white p-2.5 shadow-sm flex flex-col gap-2 ${selected ? 'ring-2 ring-warn' : ''}`}>
      <div className="flex gap-3">
        <div className="h-[84px] w-[84px] rounded-xl bg-teal-soft shrink-0 overflow-hidden flex items-center justify-center">
          {s.photo && imgOk ? (
            <img src={s.photo} alt="" loading="lazy" onError={() => setImgOk(false)} className="h-full w-full object-cover" />
          ) : (
            <MapPin className="text-teal" aria-hidden />
          )}
        </div>
        <div className="flex-1 min-w-0 flex flex-col gap-0.5">
          <div className="font-semibold leading-tight hyphens-auto [overflow-wrap:anywhere]">{s.name}</div>
          <div className="text-xs text-ink-soft flex flex-wrap gap-x-1.5">
            {s.type && <span>{s.type}</span>}
            {s.rating != null && (
              <span className="flex items-center gap-0.5">
                · <Star size={12} className="text-warn" aria-hidden /> {s.rating.toLocaleString('de-DE')}
                {s.ratingCount ? ` (${s.ratingCount.toLocaleString('de-DE')})` : ''}
              </span>
            )}
            {price && <span>· {price}</span>}
          </div>
          {cost && <div className="text-xs text-ink-soft">{cost}</div>}
          <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 mt-auto pt-1">
            <span className={`text-xs font-semibold ${open === undefined ? 'text-ink-soft' : open ? 'text-teal' : 'text-danger'}`}>
              {open === undefined ? 'Zeiten unbekannt' : open ? 'Jetzt geöffnet' : 'Jetzt geschlossen'}
            </span>
            <div className="flex gap-1.5">
              <button type="button" onClick={onDetails} aria-expanded={expanded} className="h-9 px-3 rounded-full text-sm font-semibold text-teal">
                Details
              </button>
              <button
                type="button"
                onClick={onToggle}
                aria-pressed={inRoute}
                className={`h-9 px-3 rounded-full text-sm font-semibold whitespace-nowrap ${inRoute ? 'bg-teal-soft text-teal' : 'bg-teal text-white'}`}
              >
                {inRoute ? '✓ In Route' : '+ Route'}
              </button>
            </div>
          </div>
        </div>
      </div>
      {expanded && (
        <div className="border-t border-line pt-2 px-1 flex flex-col gap-2 text-sm">
          {s.summary && <p>{s.summary}</p>}
          {s.address && <p className="text-ink-soft">{s.address}</p>}
          {extra && extra !== 'none' && (
            <div className="flex flex-wrap gap-1.5 text-xs">
              {extra.groups && <span className="rounded-full bg-teal-soft text-teal px-2 py-1">Gut für Gruppen</span>}
              {extra.children && <span className="rounded-full bg-teal-soft text-teal px-2 py-1">Kinderfreundlich</span>}
              {extra.reservable && <span className="rounded-full bg-teal-soft text-teal px-2 py-1">Reservierung möglich</span>}
            </div>
          )}
          {s.hours && (
            <ul className="text-xs text-ink-soft grid gap-0.5">
              {s.hours.map((h) => (
                <li key={h}>{h}</li>
              ))}
            </ul>
          )}
          {s.mapsUrl && (
            <a href={s.mapsUrl} target="_blank" rel="noreferrer" className="text-teal font-semibold text-sm inline-flex items-center gap-1 py-2 self-start">
              Bei Google Maps ansehen <ExternalLink size={14} aria-hidden />
            </a>
          )}
        </div>
      )}
    </li>
  )
}

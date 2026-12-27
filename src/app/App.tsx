import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowDown, ArrowUp, Bookmark, CalendarDays, Check, ChevronDown, Compass, ExternalLink, LocateFixed, MapPin, Minus, MoreHorizontal, Pencil, Plus, Route as RouteIcon, Search, Settings, Share2, Shuffle, Star, X } from 'lucide-react'
import { distM, findCity, isOpenAt, loadGoogleMaps, onAuthFailure, fetchSpot, searchNearby, searchText } from '../atlas/geo.ts'
import type { Cat, LatLng, Spot } from '../atlas/geo.ts'
import { CATS, DETOUR_TYPES, GROUPS, MODES, defaultStay, fmtDist, fmtDur, fmtTime, groupHint, ideasFor, priceLabel } from '../atlas/data.ts'
import type { CatId } from '../atlas/data.ts'
import { MapView } from './MapView.tsx'
import type { Line, Pin } from './MapView.tsx'
import { Chip, Chips, Ghost, IconBtn, Note, Primary, inputCls } from './ui.tsx'
import { addToDay, dayDate, get, ls, patchPlace, patchTrip, savePlaces, set, setUndoable, toast, uid, undo, useSaveFailed, useStore, useToast } from './store.ts'
import type { Place, Trip } from './store.ts'
import { autoPlan } from './plan.ts'
import { dayColor, errText, nowAt, useDayPlans, useMedia, useWeather, weatherKey } from './hooks.ts'
import type { DayPlan } from './hooks.ts'
import { AddOverlay, BackupButtons, InstallHelp, PlaceOverlay, SettingsOverlay, ShareOverlay, TripOverlay, frames, planTrip } from './overlays.tsx'
import { fmtDay, mapsLink } from './exporter.ts'
import { decodeTrip } from './share.ts'
import type { SharedTrip } from './share.ts'

const KEY = 'atlas.key'
const TEAL = '#0E6B5A'
const AMBER = '#A14E0E'
const GERMANY: LatLng = { lat: 52.0302, lng: 8.5325 }
type Tab = 'orte' | 'entdecken' | 'reise'
type Ov = { t: 'add'; text: string } | { t: 'place'; id: string; spot?: Spot } | { t: 'trip'; edit: boolean } | { t: 'share' } | { t: 'settings' }

const CAT_NAMES: [Cat, string][] = [['essen', 'Essen'], ['cafe', 'Cafés'], ['bar', 'Bars'], ['sehen', 'Sehenswert'], ['natur', 'Natur'], ['shopping', 'Shopping'], ['hotel', 'Hotels'], ['sonst', 'Sonstiges']]

// Was beim Öffnen in der Adresse steckt: geteilte Reise oder (Android) geteilter Text
const boot = (() => {
  const code = location.hash.startsWith('#r=') ? location.hash.slice(3) : null
  const q = new URLSearchParams(location.search)
  const text = ['title', 'text', 'url'].map((k) => q.get(k)?.trim()).filter((x, i, a) => x && a.indexOf(x) === i).join('\n').slice(0, 8000)
  if (location.search) history.replaceState(null, '', location.pathname + location.hash)
  return { code, text }
})()
let installPrompt: any = null
const installSubs = new Set<(e: any) => void>()
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault()
  installPrompt = e
  installSubs.forEach((f) => f(e))
})

export default function App() {
  const [key, setKey] = useState(() => ls(KEY))
  const [code, setCode] = useState(boot.code)
  const [editKey, setEditKey] = useState(false)
  useEffect(() => {
    // Link wird geöffnet, während ATLAS schon läuft
    const f = () => location.hash.startsWith('#r=') && setCode(location.hash.slice(3))
    window.addEventListener('hashchange', f)
    return () => window.removeEventListener('hashchange', f)
  }, [])
  if (code !== null)
    return <SharedView code={code} onClose={(taken) => {
      history.replaceState(null, '', location.pathname + (taken ? '#reise' : ''))
      setCode(null)
    }} />
  if (!key || editKey)
    return <KeySetup current={key ?? ''} onCancel={key ? () => setEditKey(false) : undefined} onSave={(k) => {
      ls(KEY, k)
      if (key) location.reload()
      else setKey(k)
    }} />
  return <Main apiKey={key} onKey={() => setEditKey(true)} />
}

function KeySetup({ current, onSave, onCancel, bad }: { current: string; onSave: (k: string) => void; onCancel?: () => void; bad?: boolean }) {
  const [val, setVal] = useState(current)
  const [err, setErr] = useState('')
  const site = location.origin + '/' + (location.pathname.split('/')[1] ? location.pathname.split('/')[1] + '/' : '') + '*'
  return (
    <div className="min-h-dvh bg-night text-white flex justify-center px-5 py-10">
      <div className="w-full max-w-lg flex flex-col gap-6">
        <div>
          <p className="font-display font-bold text-mint">ATLAS</p>
          <h1 className="font-display text-3xl font-bold leading-tight mt-1 text-balance">Einmal mit Google verbinden</h1>
          <p className="text-white/75 mt-2">Karte, Orte, Öffnungszeiten und Wege kommen live von Google. Dafür braucht ATLAS deinen eigenen Schlüssel. Er bleibt in diesem Browser.</p>
        </div>
        {bad && <p role="alert" className="rounded-xl bg-danger text-white p-4 text-sm">Google hat den Schlüssel abgelehnt. Prüfe, ob Abrechnung, die drei Schnittstellen und die Website-Adresse freigegeben sind.</p>}
        <form className="flex flex-col gap-3" onSubmit={(e) => {
          e.preventDefault()
          const k = val.trim()
          if (!/^[\w-]{20,80}$/.test(k)) return setErr('Das sieht nicht wie ein Google-Schlüssel aus. Er beginnt meist mit „AIza“ und hat keine Leerzeichen.')
          onSave(k)
        }}>
          <label className="flex flex-col gap-2 text-sm font-semibold">API-Schlüssel
            <input name="schluessel" value={val} onChange={(e) => { setVal(e.target.value); setErr('') }} placeholder="AIza…" autoComplete="off" autoCapitalize="off" spellCheck={false} aria-invalid={!!err} aria-describedby="key-err" className="h-12 rounded-xl bg-night-2 border border-line-dark px-4 text-base font-normal text-white" />
          </label>
          <p id="key-err" aria-live="polite" className={err ? 'text-sm text-mint' : 'hidden'}>{err}</p>
          <div className="flex gap-3">
            <button type="submit" className="min-h-12 flex-1 rounded-full bg-mint text-mint-ink font-semibold">Speichern und starten</button>
            {onCancel && <button type="button" onClick={onCancel} className="min-h-12 px-5 rounded-full border border-line-dark">Abbrechen</button>}
          </div>
        </form>
        <ol className="list-decimal pl-5 flex flex-col gap-2 text-sm text-white/80">
          <li>In der <a className="underline text-mint" href="https://console.cloud.google.com/google/maps-apis/overview" target="_blank" rel="noreferrer">Google Cloud Console</a> ein Projekt mit Abrechnungskonto anlegen.</li>
          <li>Diese drei Schnittstellen aktivieren: Maps JavaScript API, Places API (New), Routes API.</li>
          <li>Unter „Anmeldedaten“ einen API-Schlüssel erstellen und bei „Websites“ diese Adresse eintragen:<code className="block mt-1 rounded-lg bg-night-2 px-2 py-1 text-mint break-all">{site}</code></li>
        </ol>
        <details className="rounded-xl bg-white text-ink p-4"><summary className="font-semibold text-sm">Schon Orte auf einem anderen Gerät?</summary><div className="pt-3"><BackupButtons /></div></details>
        <Toast />
      </div>
    </div>
  )
}

function Toast({ lift }: { lift?: boolean }) {
  const t = useToast()
  return (
    <div aria-live="polite" className={`fixed inset-x-4 z-50 flex justify-center pointer-events-none ${lift ? 'bottom-[calc(84px+env(safe-area-inset-bottom))]' : 'bottom-[calc(20px+env(safe-area-inset-bottom))]'}`}>
      {t && (
        <div className="pointer-events-auto bg-night text-white rounded-full min-h-12 pl-5 pr-2 flex items-center gap-2 text-sm shadow-xl max-w-md">
          <span className="py-2 pr-3">{t.text}</span>
          {t.undo && <button type="button" onClick={undo} className="h-9 px-3 rounded-full text-mint font-semibold shrink-0">Rückgängig</button>}
        </div>
      )}
    </div>
  )
}

function SharedView({ code, onClose }: { code: string; onClose: (taken: boolean) => void }) {
  const [t, setT] = useState<SharedTrip | null>(null)
  const [err, setErr] = useState<string | null>(null)
  useEffect(() => {
    setT(null)
    setErr(null)
    decodeTrip(code).then(setT, (e) => setErr(e.message))
  }, [code])
  function take() {
    if (!t) return
    const spots: Spot[] = t.days.flat().map(({ stay: _s, ...p }) => p)
    const id = uid()
    set((s) => {
      const places = { ...s.places }
      for (const p of spots) places[p.id] ??= { ...p, lists: [], added: Date.now() }
      const trip: Trip = { id, name: t.name, city: t.city, center: t.center, start: t.start, from: t.from, to: t.to, mode: t.mode, days: t.days.map((d) => d.map((p) => ({ id: p.id, stay: p.stay }))), rest: [] }
      return { ...s, places, trips: [trip, ...s.trips], trip: id, center: s.center ?? t.center, city: s.city || t.city }
    })
    toast('Reise übernommen')
    onClose(true)
  }
  return (
    <div className="min-h-dvh bg-ground">
      <header className="bg-night text-white px-5 pt-[calc(24px+env(safe-area-inset-top))] pb-6">
        <div className="max-w-xl mx-auto">
          <p className="font-display font-bold text-mint">ATLAS</p>
          <h1 className="font-display text-3xl font-bold leading-tight mt-1 text-balance [overflow-wrap:anywhere]">{t ? t.name : err ? 'Reise nicht lesbar' : 'Reise wird geöffnet…'}</h1>
          {t && <p className="text-white/75 mt-1">{[t.city !== t.name && t.city, `${t.days.length} ${t.days.length === 1 ? 'Tag' : 'Tage'} ab ${fmtDay(dayDate(t, 0), true)}`].filter(Boolean).join(' · ')}</p>}
        </div>
      </header>
      <main className="max-w-xl mx-auto px-4 py-5 pb-28 flex flex-col gap-4">
        {err && <Note bad>{err} Bitte den Absender, den Link noch einmal zu schicken.</Note>}
        {t?.days.map((d, i) => {
          const m = mapsLink(d, t.mode)
          return (
            <section key={i} className="rounded-2xl bg-white p-4 flex flex-col gap-3">
              <h2 className="font-display font-bold flex items-center gap-2"><Dot i={i} /> Tag {i + 1} · {fmtDay(dayDate(t, i), true)}</h2>
              {!d.length && <p className="text-sm text-ink-soft">Noch frei</p>}
              <ol className="flex flex-col gap-2">
                {d.map((p, k) => (
                  <li key={p.id} className="flex gap-3 items-baseline text-[15px]">
                    <span className="w-5 text-right text-ink-soft tabular-nums shrink-0">{k + 1}</span>
                    <span className="flex-1 min-w-0 [overflow-wrap:anywhere]">{p.name}</span>
                    {p.stay > 0 && <span className="text-xs text-ink-soft shrink-0">{fmtDur(p.stay)}</span>}
                  </li>
                ))}
              </ol>
              {m && <a href={m} target="_blank" rel="noreferrer" className="self-start min-h-11 px-4 rounded-full border border-line font-semibold text-sm flex items-center gap-2"><ExternalLink size={16} aria-hidden /> Tag in Google Maps</a>}
            </section>
          )
        })}
      </main>
      <div className="fixed inset-x-0 bottom-0 bg-white border-t border-line p-3 pb-[calc(12px+env(safe-area-inset-bottom))]">
        <div className="max-w-xl mx-auto flex gap-2">
          <Ghost className={t ? '' : 'flex-1'} onClick={() => onClose(false)}>{t ? 'Nicht jetzt' : 'ATLAS öffnen'}</Ghost>
          {t && <Primary className="flex-1" onClick={take}>In mein ATLAS übernehmen</Primary>}
        </div>
      </div>
    </div>
  )
}

const Dot = ({ i }: { i: number }) => <span aria-hidden className="h-3 w-3 rounded-full shrink-0" style={{ background: dayColor(i) }} />

type Snap = 'klein' | 'halb' | 'gross'

function Main({ apiKey, onKey }: { apiKey: string; onKey: () => void }) {
  const st = useStore()
  const desktop = useMedia('(min-width: 1024px)')
  const [ready, setReady] = useState(false)
  const [fatal, setFatal] = useState<string | null>(null)
  const [authBad, setAuthBad] = useState(false)
  const [tab, setTabRaw] = useState<Tab>(() => (['orte', 'entdecken', 'reise'].includes(location.hash.slice(1)) ? (location.hash.slice(1) as Tab) : 'orte'))
  const [ov, setOv] = useState<Ov | null>(null)
  const [snap, setSnap] = useState<Snap>('halb')
  const [active, setActive] = useState<string | null>(null)
  const [me, setMe] = useState<LatLng | null>(null)
  const [mapC, setMapC] = useState<LatLng | null>(null)
  const [focus, setFocus] = useState<{ key: string; pts: LatLng[] } | null>(null)
  const [prompt, setPrompt] = useState<any>(installPrompt)
  // Orte
  const [listF, setListF] = useState<string | null>(null)
  const [catF, setCatF] = useState<Cat | null>(null)
  // Entdecken
  const [results, setResults] = useState<Spot[]>([])
  // Reise
  const [day, setDay] = useState<number | null>(null)
  const [detours, setDetours] = useState<(Spot & { off: number })[] | null>(null)

  const saveFailed = useSaveFailed()
  const trip = st.trips.find((t) => t.id === st.trip) ?? null
  const { days, error: routeError } = useDayPlans(st, trip, ready && tab === 'reise')
  const weather = useWeather(tab === 'reise' ? trip : null)
  const shownDay = trip && day !== null && day < trip.days.length ? day : null

  useEffect(() => {
    const off = onAuthFailure(() => setAuthBad(true))
    loadGoogleMaps(apiKey).then(() => setReady(true), (e) => setFatal(errText(e)))
    void navigator.storage?.persist?.()
    installSubs.add(setPrompt)
    return () => {
      off()
      installSubs.delete(setPrompt)
    }
  }, [apiKey])

  // Zurück-Taste schließt erst das offene Fenster statt der App
  const openOv = useCallback((o: Ov) => {
    if (!history.state?.ov) history.pushState({ ov: 1 }, '')
    setOv(o)
  }, [])
  const closing = useRef(false)
  const closeOv = useCallback(() => {
    if (!history.state?.ov) return setOv(null)
    if (closing.current) return // Doppeltipp soll ATLAS nicht verlassen
    closing.current = true
    history.back()
  }, [])
  useEffect(() => {
    const f = () => {
      closing.current = false
      if (!history.state?.ov) setOv(null)
    }
    window.addEventListener('popstate', f)
    return () => window.removeEventListener('popstate', f)
  }, [])
  const setTab = useCallback((t: Tab) => {
    setTabRaw(t)
    setActive(null)
    setFocus(null)
    setSnap((s) => (s === 'klein' ? 'halb' : s))
    history.replaceState(history.state, '', '#' + t)
  }, [])

  // Auf Android über „Teilen" hereingekommen
  useEffect(() => {
    if (ready && boot.text) {
      openOv({ t: 'add', text: boot.text })
      boot.text = ''
    }
  }, [ready, openOv])

  // Übernommene Orte aus einem Link haben noch keine Öffnungszeiten: einmal nachladen
  const stale = trip ? trip.days.flat().filter((q) => st.places[q.id] && !st.places[q.id].fresh).map((q) => q.id).join() : ''
  useEffect(() => {
    if (!ready || tab !== 'reise' || !stale) return
    let off = false
    ;(async () => {
      for (const id of stale.split(',').slice(0, 40)) {
        if (off) return
        try {
          patchPlace(id, { ...(await fetchSpot(id)), fresh: Date.now() }, true)
        } catch (e) {
          // Ort gibt es nicht mehr: weiter. Alles andere (offline, Limit, Schlüssel) träfe auch den Rest.
          if (!/NOT_FOUND|INVALID_ARGUMENT|not found/i.test(String((e as Error)?.message ?? e))) return
        }
      }
    })()
    return () => {
      off = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, tab, trip?.id])

  const all = useMemo(() => Object.values(st.places).sort((a, b) => b.added - a.added), [st.places])
  const lists = listF && st.lists.some((l) => l.id === listF) ? listF : null
  const shown = useMemo(() => all.filter((p) => (!lists || p.lists.includes(lists)) && (!catF || (p.cat ?? 'sonst') === catF)), [all, lists, catF])

  const pins = useMemo((): Pin[] => {
    const pin = (p: Place): Pin => ({ id: p.id, lat: p.lat, lng: p.lng, title: p.name, color: TEAL, cat: p.cat, faded: p.visited })
    if (tab === 'orte') return shown.map(pin)
    if (tab === 'entdecken') {
      const ids = new Set(results.map((r) => r.id))
      return [...all.filter((p) => !ids.has(p.id)).map((p) => ({ ...pin(p), small: true })), ...results.map((r) => ({ id: r.id, lat: r.lat, lng: r.lng, title: r.name, color: st.places[r.id] ? TEAL : AMBER, cat: r.cat }))]
    }
    if (!trip) return all.map(pin)
    const out: Pin[] = days.flatMap((d, i) => d.places.map((p, k) => ({ id: p.id, lat: p.lat, lng: p.lng, title: p.name, color: dayColor(i), label: String(k + 1), faded: shownDay !== null && shownDay !== i })))
    if (trip.base) out.push({ id: trip.base.id, lat: trip.base.lat, lng: trip.base.lng, title: trip.base.name, color: '#15211D', cat: 'hotel' })
    detours?.forEach((s) => out.push({ id: s.id, lat: s.lat, lng: s.lng, title: s.name, color: AMBER, cat: s.cat, small: true }))
    return out
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, shown, all, results, trip, st.places, shownDay, detours])

  const lineKey = days.map((d) => d.exact + ':' + d.path.length + ':' + d.path[0]?.lat).join()
  const lines = useMemo((): Line[] => (tab === 'reise' ? days.flatMap((d, i) => (d.path.length > 1 ? [{ path: d.path, color: dayColor(i), dashed: !d.exact, faded: shownDay !== null && shownDay !== i }] : [])) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [tab, lineKey, trip, shownDay])

  const fit = useMemo(() => {
    if (focus) return focus
    if (tab === 'orte') return { key: `o:${lists}:${catF}:${shown.length}`, pts: nearCluster(shown) }
    if (tab === 'entdecken') return { key: 'e:' + results.map((r) => r.id).join(), pts: results }
    if (!trip) return { key: 'r', pts: [] }
    const pts = shownDay !== null ? days[shownDay].places : days.flatMap((d) => d.places)
    return { key: `r:${trip.id}:${shownDay}:${pts.map((p) => p.id).join()}`, pts: pts.length ? [...pts, ...(trip.base ? [trip.base] : [])] : [trip.center] }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus, tab, lists, catF, shown, results, trip, shownDay])

  const showOnMap = useCallback((p: LatLng, id: string) => {
    closeOv()
    setActive(id)
    setFocus({ key: 'f:' + id + Date.now(), pts: [{ lat: p.lat, lng: p.lng }] })
    setSnap('klein')
  }, [closeOv])

  function locate() {
    if (!navigator.geolocation) return toast('Dieser Browser kennt deinen Standort nicht')
    navigator.geolocation.getCurrentPosition(
      (g) => {
        const p = { lat: g.coords.latitude, lng: g.coords.longitude }
        setMe(p)
        setFocus({ key: 'me' + Date.now(), pts: [p] })
      },
      (e) => toast(e.code === 1 ? 'Standort ist gesperrt. Erlaube ihn in den Browser-Einstellungen.' : 'Standort gerade nicht verfügbar'),
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 30000 },
    )
  }

  if (authBad) return <KeySetup bad current={apiKey} onSave={(k) => { ls(KEY, k); location.reload() }} />

  const h = window.innerHeight
  const visible = desktop ? 0 : snap === 'klein' ? 92 : snap === 'halb' ? Math.round(h * 0.46) : h - 64 - 76
  const tabs = (
    <nav aria-label="Bereiche" className="flex h-16 lg:h-14 lg:border-b border-line bg-white shrink-0">
      {([['orte', 'Orte', Bookmark], ['entdecken', 'Entdecken', Compass], ['reise', 'Reise', CalendarDays]] as const).map(([id, label, Icon]) => (
        <button key={id} type="button" aria-current={tab === id ? 'page' : undefined} onClick={() => setTab(id)} className={`flex-1 flex flex-col lg:flex-row items-center justify-center gap-0.5 lg:gap-2 text-xs lg:text-sm font-semibold ${tab === id ? 'text-teal' : 'text-ink-soft'}`}>
          <Icon size={22} strokeWidth={tab === id ? 2.4 : 1.8} aria-hidden /> {label}
        </button>
      ))}
    </nav>
  )
  const body = (
    <>
      {fatal && <Note bad>{fatal}</Note>}
      {saveFailed && <Note bad>Nicht gespeichert: Der Speicher dieses Browsers ist voll oder gesperrt. Sichere deine Orte jetzt unter Einstellungen als Datei.</Note>}
      {tab === 'orte' && <PlacesTab all={all} shown={shown} lists={lists} setList={setListF} cat={catF} setCat={setCatF} onOpen={(id) => openOv({ t: 'place', id })} onAdd={() => openOv({ t: 'add', text: '' })} onDiscover={() => setTab('entdecken')} />}
      <div className={tab === 'entdecken' ? 'flex flex-col gap-4' : 'hidden'}><DiscoverTab ready={ready} visible={tab === 'entdecken'} mapC={mapC} results={results} setResults={setResults} onOpen={(s) => openOv({ t: 'place', id: s.id, spot: s })} /></div>
      {tab === 'reise' && <TripTab trip={trip} days={days} day={shownDay} setDay={(d) => { setDay(d); setDetours(null); setFocus(null) }} weather={weather} error={routeError} detours={detours} setDetours={setDetours} ready={ready}
        onOpen={(id) => openOv({ t: 'place', id })} onNew={() => openOv({ t: 'trip', edit: false })} onEdit={() => openOv({ t: 'trip', edit: true })} onShare={() => openOv({ t: 'share' })} onDiscover={() => { if (trip) set((s) => ({ ...s, city: trip.city, center: trip.center })); setTab('entdecken') }} />}
    </>
  )

  return (
    <div className="h-dvh overflow-hidden relative bg-ground text-ink lg:grid lg:grid-cols-[440px_1fr]">
      <div className="absolute inset-0 lg:relative lg:order-2 lg:h-dvh isolate overflow-hidden">
        <MapView ready={ready} center={st.center ?? GERMANY} pins={pins} lines={lines} active={active} fit={fit} me={me} pad={{ top: 76, bottom: desktop ? 0 : visible + 64 }}
          onPin={(id) => {
            setActive(id)
            const s = results.find((r) => r.id === id) ?? detours?.find((r) => r.id === id)
            openOv({ t: 'place', id, spot: get().places[id] ? undefined : s })
          }}
          onPoi={(id) => { setActive(id); openOv({ t: 'place', id }) }} onMove={setMapC} onError={(e) => setFatal(errText(e))} />
        {!ready && !fatal && <p className="absolute inset-x-0 top-1/4 text-center text-sm text-ink-soft">Karte lädt…</p>}
        <div className="absolute inset-x-3 top-[calc(12px+env(safe-area-inset-top))] flex gap-2 lg:max-w-lg">
          <button type="button" onClick={() => openOv({ t: 'add', text: '' })} className="flex-1 min-w-0 h-12 rounded-full bg-white shadow-lg flex items-center gap-3 px-4 text-left text-[15px] text-ink-soft">
            <Search size={20} className="text-teal shrink-0" aria-hidden /><span className="truncate">Ort, Text oder Link einfügen</span>
          </button>
          <button type="button" aria-label="Einstellungen" onClick={() => openOv({ t: 'settings' })} className="h-12 w-12 shrink-0 rounded-full bg-white shadow-lg flex items-center justify-center text-ink-soft"><Settings size={20} /></button>
        </div>
        <button type="button" aria-label="Mein Standort" onClick={locate} style={desktop ? undefined : { bottom: visible + 64 + 12 }} className={`absolute right-3 lg:bottom-8 h-12 w-12 rounded-full bg-white shadow-lg flex items-center justify-center text-teal ${snap === 'gross' && !desktop ? 'hidden' : ''}`}><LocateFixed size={22} /></button>
      </div>

      {desktop ? (
        <div className="order-1 h-dvh bg-white border-r border-line flex flex-col min-h-0 relative z-10">
          {tabs}
          <div className="flex-1 min-h-0 overflow-y-auto p-4 flex flex-col gap-4">{body}</div>
        </div>
      ) : (
        <>
          <Sheet snap={snap} setSnap={setSnap} visible={visible} full={h - 64 - 76} resetKey={tab + shownDay}>{body}</Sheet>
          <div className="absolute inset-x-0 bottom-0 z-20 bg-white border-t border-line pb-[env(safe-area-inset-bottom)]">{tabs}</div>
        </>
      )}

      {ov?.t === 'add' && <AddOverlay initial={ov.text} near={mapC ?? st.center} onClose={closeOv} onSaved={(ids) => {
        closeOv()
        setTab('orte')
        setListF(null)
        setCatF(null)
        const pts = ids.map((id) => get().places[id])
        setFocus({ key: 'n' + Date.now(), pts })
        toast(ids.length === 1 ? 'Ort gemerkt' : `${ids.length} Orte gemerkt`)
      }} />}
      {ov?.t === 'place' && <PlaceOverlay key={ov.id} id={ov.id} spot={ov.spot} onClose={closeOv} onShow={showOnMap} />}
      {ov?.t === 'trip' && <TripOverlay trip={ov.edit && trip ? trip : undefined} near={st.city} onClose={closeOv} onDone={() => { closeOv(); setTab('reise'); setDay(null) }} />}
      {ov?.t === 'share' && trip && <ShareOverlay trip={trip} days={days} onClose={closeOv} />}
      {ov?.t === 'settings' && <SettingsOverlay onClose={closeOv} onKey={onKey} prompt={prompt} />}
      <Toast lift={!desktop || !!ov} />
    </div>
  )
}

// Liegen gemerkte Orte über die Welt verteilt, zeigt die Karte zuerst die Gegend des neuesten Ortes
function nearCluster(l: Place[]): LatLng[] {
  if (!l.length) return []
  const near = l.filter((p) => distM(p, l[0]) < 60000)
  return near
}

function Sheet({ snap, setSnap, visible, full, resetKey, children }: { snap: Snap; setSnap: (s: Snap) => void; visible: number; full: number; resetKey: string; children: React.ReactNode }) {
  const [drag, setDrag] = useState<number | null>(null)
  const from = useRef({ y: 0, v: 0, moved: false })
  const scroll = useRef<HTMLDivElement>(null)
  useEffect(() => {
    scroll.current?.scrollTo(0, 0)
  }, [resetKey])
  const v = drag ?? visible
  const order: Snap[] = ['klein', 'halb', 'gross']
  return (
    <section aria-label="Liste" className={`absolute inset-x-0 bottom-[calc(64px+env(safe-area-inset-bottom))] z-10 bg-white rounded-t-2xl shadow-[0_-4px_20px_rgba(0,0,0,.14)] flex flex-col ${drag === null ? 'transition-transform duration-300' : ''}`} style={{ height: full, transform: `translateY(${full - v}px)` }}>
      <button type="button" aria-label={snap === 'gross' ? 'Liste verkleinern' : 'Liste vergrößern'} className="h-7 shrink-0 w-full flex items-center justify-center touch-none"
        onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); from.current = { y: e.clientY, v: visible, moved: false } }}
        onPointerMove={(e) => {
          if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
          const d = from.current.y - e.clientY
          if (Math.abs(d) > 6) from.current.moved = true
          if (from.current.moved) setDrag(Math.max(60, Math.min(full, from.current.v + d)))
        }}
        onPointerUp={() => {
          if (drag !== null) {
            const at = [92, window.innerHeight * 0.46, full]
            const i = at.reduce((b, x, k) => (Math.abs(x - drag) < Math.abs(at[b] - drag) ? k : b), 0)
            setSnap(order[i])
          }
          setDrag(null)
        }}
        onPointerCancel={() => setDrag(null)}
        onClick={() => { if (!from.current.moved) setSnap(snap === 'klein' ? 'halb' : snap === 'halb' ? 'gross' : 'halb'); from.current.moved = false }}>
        <span className="h-1.5 w-11 rounded-full bg-line" />
      </button>
      <div ref={scroll} className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 flex flex-col gap-4 [&>*]:shrink-0" style={{ paddingBottom: full - v + 24 }}>{children}</div>
    </section>
  )
}

function Thumb({ s }: { s: Spot }) {
  const [bad, setBad] = useState(false)
  return (
    <span className="h-16 w-16 rounded-xl bg-teal-soft shrink-0 overflow-hidden flex items-center justify-center">
      {s.photo && !bad ? <img src={s.photo} alt="" width={64} height={64} loading="lazy" onError={() => setBad(true)} className="h-full w-full object-cover" /> : <MapPin size={22} className="text-teal" aria-hidden />}
    </span>
  )
}

function SpotRow({ s, onOpen, extra, action }: { s: Spot; onOpen: () => void; extra?: string; action?: React.ReactNode }) {
  const open = isOpenAt(s.periods, nowAt(s))
  return (
    <li className="flex items-center gap-1 [content-visibility:auto] [contain-intrinsic-size:auto_88px]">
      <button type="button" onClick={onOpen} className="flex-1 min-w-0 flex items-center gap-3 py-3 text-left">
        <Thumb s={s} />
        <span className="min-w-0 flex flex-col gap-0.5">
          <span className="font-semibold leading-snug line-clamp-2 [overflow-wrap:anywhere]">{s.name}</span>
          <span className="text-xs text-ink-soft flex flex-wrap items-center gap-x-1.5">
            {s.type && <span>{s.type}</span>}
            {s.rating != null && <span className="flex items-center gap-0.5"><Star size={12} aria-hidden /> {s.rating.toLocaleString('de-DE')}</span>}
            {priceLabel(s) && <span>{priceLabel(s)}</span>}
          </span>
          <span className="text-xs flex flex-wrap gap-x-1.5"><span className={`font-semibold ${open === undefined ? 'text-ink-soft' : open ? 'text-teal' : 'text-danger'}`}>{open === undefined ? 'Zeiten unbekannt' : open ? 'Jetzt geöffnet' : 'Jetzt geschlossen'}</span>{extra && <span className="text-ink-soft truncate">{extra}</span>}</span>
        </span>
      </button>
      {action}
    </li>
  )
}

function PlacesTab({ all, shown, lists, setList, cat, setCat, onOpen, onAdd, onDiscover }: { all: Place[]; shown: Place[]; lists: string | null; setList: (l: string | null) => void; cat: Cat | null; setCat: (c: Cat | null) => void; onOpen: (id: string) => void; onAdd: () => void; onDiscover: () => void }) {
  const st = useStore()
  const cats = CAT_NAMES.filter(([c]) => all.some((p) => (p.cat ?? 'sonst') === c))
  if (!all.length)
    return (
      <div className="flex flex-col gap-4">
        <h1 className="font-display text-2xl font-bold text-balance">Merk dir deinen ersten Ort</h1>
        <p className="text-[15px] text-ink-soft leading-relaxed">Tippe auf einen Ort in der Karte oder füge einen Namen, eine Liste oder die Bildunterschrift eines Videos ein. ATLAS setzt alles auf die Karte.</p>
        <div className="flex flex-wrap gap-2"><Primary onClick={onAdd}><Plus size={18} aria-hidden /> Orte einfügen</Primary><Ghost onClick={onDiscover} className="min-h-12">Vorschläge ansehen</Ghost></div>
      </div>
    )
  return (
    <>
      <h1 className="font-display text-xl font-bold">{shown.length === all.length ? `${all.length} ${all.length === 1 ? 'Ort' : 'Orte'} gemerkt` : `${shown.length} von ${all.length} Orten`}</h1>
      {st.lists.length > 0 && (
        <Chips label="Listen">
          <Chip on={!lists} onClick={() => setList(null)}>Alle Listen</Chip>
          {st.lists.map((l) => <Chip key={l.id} on={lists === l.id} onClick={() => setList(lists === l.id ? null : l.id)}>{l.name}</Chip>)}
        </Chips>
      )}
      {cats.length > 1 && <Chips label="Kategorien">{cats.map(([c, n]) => <Chip key={c} on={cat === c} onClick={() => setCat(cat === c ? null : c)}>{n}</Chip>)}</Chips>}
      {!shown.length && <Note>In dieser Auswahl liegt noch kein Ort. Öffne einen Ort, um ihn einer Liste zuzuordnen.</Note>}
      <ul className="flex flex-col divide-y divide-line">
        {shown.map((p) => <SpotRow key={p.id} s={p} onOpen={() => onOpen(p.id)} extra={p.visited ? 'Schon besucht' : p.note} />)}
      </ul>
    </>
  )
}

function DiscoverTab({ ready, visible, mapC, results, setResults, onOpen }: { ready: boolean; visible: boolean; mapC: LatLng | null; results: Spot[]; setResults: (r: Spot[]) => void; onOpen: (s: Spot) => void }) {
  const st = useStore()
  const { persons, group } = st
  const [input, setInput] = useState(st.city)
  const [where, setWhere] = useState<{ c: LatLng; name: string | null } | null>(st.center && st.city ? { c: st.center, name: st.city } : null)
  const [cat, setCat] = useState<CatId>('erleben')
  const [idea, setIdea] = useState('')
  const [openNow, setOpenNow] = useState(false)
  const [who, setWho] = useState(false)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [done, setDone] = useState(false)
  const ideas = ideasFor(group, persons)
  const act = ideas.includes(idea) ? idea : ideas[0]
  const seq = useRef(0)
  const last = useRef('')
  const adopted = useRef(st.city)

  // Von einer Reise hierher gewechselt: dort suchen
  useEffect(() => {
    if (visible && st.center && st.city && st.city !== adopted.current) {
      adopted.current = st.city
      setInput(st.city)
      setWhere({ c: st.center, name: st.city })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, st.city])

  const q = cat === 'erleben' ? act : CATS.find((x) => x.id === cat)!.query(group, persons)
  useEffect(() => {
    if (!ready || !visible || !where) return
    const ask = JSON.stringify([where, q, openNow])
    if (ask === last.current) return // schon bezahlt
    last.current = ask
    const my = ++seq.current
    setBusy(true)
    setErr(null)
    searchText(where.name ? `${q} in ${where.name}` : q, where.c, { openNow, max: 15 })
      .then((l) => { if (my === seq.current) { setResults(l); setDone(true) } })
      .catch((e) => { if (my === seq.current) { last.current = ''; setErr(errText(e)); setResults([]) } })
      .finally(() => my === seq.current && setBusy(false))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, visible, where, q, openNow])

  async function go(e: React.FormEvent) {
    e.preventDefault()
    if (!ready || !input.trim()) return
    setBusy(true)
    setErr(null)
    try {
      const c = await findCity(input.trim())
      if (!c) return setErr(`„${input}“ wurde nicht gefunden.`)
      setInput(c.name)
      adopted.current = c.name
      setWhere({ c: c.center, name: c.name })
      set((s) => ({ ...s, city: c.name, center: c.center }))
    } catch (x) {
      setErr(errText(x))
    } finally {
      setBusy(false)
    }
  }
  const moved = where && mapC && distM(where.c, mapC) > 4000
  const hint = groupHint(group, persons)
  return (
    <>
      <form onSubmit={go} className="flex gap-2">
        <input name="stadt" aria-label="Stadt" value={input} maxLength={80} onChange={(e) => setInput(e.target.value)} placeholder="In welcher Stadt?" className={inputCls} />
        <Primary type="submit" disabled={!ready || busy}>Suchen</Primary>
      </form>
      <button type="button" aria-expanded={who} onClick={() => setWho(!who)} className="flex items-center justify-between min-h-11 text-sm font-semibold text-left -my-2">
        <span>Für {persons} {persons === 1 ? 'Person' : 'Personen'} · {GROUPS.find((g) => g.id === group)!.label}</span><ChevronDown size={18} aria-hidden className={who ? 'rotate-180' : ''} />
      </button>
      {who && (
        <div className="flex flex-col gap-3">
          <div className="flex items-center gap-1"><span className="flex-1 text-sm">Personen</span>
            <IconBtn label="Eine Person weniger" disabled={persons <= 1} onClick={() => set((s) => ({ ...s, persons: s.persons - 1 }))}><Minus size={18} /></IconBtn>
            <span className="w-8 text-center font-semibold tabular-nums" aria-live="polite">{persons}</span>
            <IconBtn label="Eine Person mehr" disabled={persons >= 30} onClick={() => set((s) => ({ ...s, persons: s.persons + 1 }))}><Plus size={18} /></IconBtn>
          </div>
          <Chips label="Wer kommt mit?">{GROUPS.map((g) => <Chip key={g.id} on={group === g.id} onClick={() => set((s) => ({ ...s, group: g.id, persons: g.id === 'allein' ? 1 : g.id === 'paar' ? 2 : Math.max(3, s.persons) }))}>{g.label}</Chip>)}</Chips>
          {hint && <p className="text-xs text-ink-soft">{hint}</p>}
        </div>
      )}
      {!where ? (
        <Note>Gib oben eine Stadt ein. Dann schlägt ATLAS Unternehmungen, Restaurants und mehr vor.</Note>
      ) : (
        <>
          <Chips label="Kategorien">
            {CATS.map((c) => <Chip key={c.id} on={cat === c.id} onClick={() => setCat(c.id)}>{c.label}</Chip>)}
            <Chip on={openNow} onClick={() => setOpenNow(!openNow)}>Jetzt geöffnet</Chip>
          </Chips>
          {cat === 'erleben' && <Chips label="Ideen">{ideas.map((i) => <button key={i} type="button" aria-pressed={act === i} onClick={() => setIdea(i)} className={`h-10 px-1 mr-2 text-sm whitespace-nowrap shrink-0 border-b-2 ${act === i ? 'border-teal text-teal font-semibold' : 'border-transparent text-ink-soft'}`}>{i}</button>)}</Chips>}
          {moved && <Ghost onClick={() => setWhere({ c: mapC, name: null })}>Im Kartenausschnitt suchen</Ghost>}
          {err && <Note bad>{err}</Note>}
          {busy && !results.length && <div aria-label="Lädt" className="flex flex-col gap-3">{[0, 1, 2].map((i) => <div key={i} className="h-16 rounded-xl bg-ground animate-pulse" />)}</div>}
          {!busy && !err && done && !results.length && <Note>Dazu hat Google hier nichts gefunden. Probier eine andere Idee oder Kategorie.</Note>}
          <ul className={`flex flex-col divide-y divide-line ${busy ? 'opacity-50' : ''}`}>
            {results.map((s) => {
              const on = !!st.places[s.id]
              return <SpotRow key={s.id} s={s} onOpen={() => onOpen(s)} action={
                <button type="button" disabled={on} aria-label={on ? `${s.name} ist gemerkt` : `${s.name} merken`} onClick={() => { savePlaces([s]); toast('Ort gemerkt') }} className={`h-11 w-11 shrink-0 rounded-full flex items-center justify-center ${on ? 'text-teal' : 'bg-teal text-white'}`}>{on ? <Check size={20} /> : <Plus size={20} />}</button>
              } />
            })}
          </ul>
        </>
      )}
    </>
  )
}

function TripTab({ trip, days, day, setDay, weather, error, detours, setDetours, ready, onOpen, onNew, onEdit, onShare, onDiscover }: {
  trip: Trip | null; days: DayPlan[]; day: number | null; setDay: (d: number | null) => void; weather: ReturnType<typeof useWeather>; error: string | null
  detours: (Spot & { off: number })[] | null; setDetours: (d: (Spot & { off: number })[] | null) => void; ready: boolean
  onOpen: (id: string) => void; onNew: () => void; onEdit: () => void; onShare: () => void; onDiscover: () => void
}) {
  const st = useStore()
  if (!trip)
    return (
      <div className="flex flex-col gap-4">
        <h1 className="font-display text-2xl font-bold text-balance">Aus deinen Orten wird ein Plan</h1>
        <p className="text-[15px] text-ink-soft leading-relaxed">Sag, wohin und wie viele Tage. ATLAS verteilt deine gemerkten Orte so, dass die Wege kurz sind und alles geöffnet hat.</p>
        <Primary onClick={onNew} className="self-start"><Plus size={18} aria-hidden /> Reise planen</Primary>
      </div>
    )
  const count = trip.days.flat().length
  return (
    <>
      <div className="flex items-start gap-1">
        <div className="flex-1 min-w-0">
          {st.trips.length > 1 ? (
            <select aria-label="Reise wählen" value={trip.id} onChange={(e) => { set((s) => ({ ...s, trip: e.target.value })); setDay(null) }} className="font-display text-xl font-bold max-w-full truncate bg-transparent h-11 -ml-1">
              {st.trips.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
          ) : <h1 className="font-display text-xl font-bold [overflow-wrap:anywhere] py-2">{trip.name}</h1>}
        </div>
        <IconBtn label="Reise teilen" onClick={onShare}><Share2 size={20} /></IconBtn>
        <IconBtn label="Reise bearbeiten" onClick={onEdit}><Pencil size={20} /></IconBtn>
        <IconBtn label="Neue Reise" onClick={onNew}><Plus size={22} /></IconBtn>
      </div>
      <p className="text-sm text-ink-soft -mt-4">{fmtDay(dayDate(trip, 0))}{trip.days.length > 1 ? ` bis ${fmtDay(dayDate(trip, trip.days.length - 1))}` : ''} · {count} {count === 1 ? 'Ort' : 'Orte'} · {MODES.find((m) => m.id === trip.mode)!.label}</p>
      <Chips label="Tage">
        <Chip on={day === null} onClick={() => setDay(null)}>Alle Tage</Chip>
        {trip.days.map((_, i) => <Chip key={i} on={day === i} onClick={() => setDay(i)} className="flex items-center gap-2">{day !== i && <Dot i={i} />}Tag {i + 1}</Chip>)}
      </Chips>
      {error && <Note bad>{error}<span className="block mt-1">Gestrichelte Wege sind geschätzt.</span></Note>}
      {day === null ? (
        <>
          <ul className="flex flex-col divide-y divide-line -my-2">
            {days.map((d, i) => {
              const w = weather[weatherKey(trip, i)]
              const bad = d.rows.filter((r) => r.status === 'zu').length
              return (
                <li key={i}>
                  <button type="button" onClick={() => setDay(i)} className="w-full text-left py-3.5 flex gap-3">
                    <span aria-hidden className="h-8 w-8 rounded-full text-white text-sm font-semibold flex items-center justify-center shrink-0" style={{ background: dayColor(i) }}>{i + 1}</span>
                    <span className="min-w-0 flex-1 flex flex-col gap-0.5">
                      <span className="flex justify-between gap-2"><span className="font-semibold">{fmtDay(dayDate(trip, i), true)}</span>{w && <span className="text-xs text-ink-soft shrink-0 pt-0.5">{w.text}, {w.hi}°</span>}</span>
                      <span className="text-sm text-ink-soft line-clamp-2">{d.places.length ? d.places.map((p) => p.name).join(' · ') : 'Noch frei'}</span>
                      {d.places.length > 0 && <span className="text-xs text-ink-soft tabular-nums">{fmtDur(Math.round(d.travel))} unterwegs · fertig um {fmtTime(d.end!)}</span>}
                      {bad > 0 && <span className="text-xs font-semibold text-danger">{bad} {bad === 1 ? 'Ort hat' : 'Orte haben'} dann geschlossen</span>}
                    </span>
                  </button>
                </li>
              )
            })}
          </ul>
          <div className="flex flex-wrap gap-2">
            {count + trip.rest.length > 1 && <Ghost onClick={() => setUndoable('Reise neu geplant', (s) => ({ ...s, trips: s.trips.map((t) => (t.id === trip.id ? planTrip(t, [...t.days.flat(), ...t.rest].map((q) => q.id)) : t)) }))}><Shuffle size={16} aria-hidden /> Neu verteilen</Ghost>}
            <Ghost onClick={onDiscover}><Compass size={16} aria-hidden /> Orte entdecken</Ghost>
          </div>
        </>
      ) : <DayView trip={trip} d={days[day]} i={day} w={weather[weatherKey(trip, day)]} ready={ready} detours={detours} setDetours={setDetours} onOpen={onOpen} onDiscover={onDiscover} />}
      {trip.rest.length > 0 && (
        <section className="flex flex-col gap-1">
          <h2 className="font-display font-bold">Noch nicht eingeplant</h2>
          <ul className="divide-y divide-line">
            {trip.rest.map((q) => (
              <li key={q.id} className="flex items-center gap-2 py-2">
                <button type="button" onClick={() => onOpen(q.id)} className="flex-1 min-w-0 text-left min-h-11"><span className="block font-semibold text-[15px] truncate">{st.places[q.id]?.name}</span><span className="block text-xs text-ink-soft">{q.why === 'zu' ? 'Hat an deinen Reisetagen geschlossen' : 'Passt zeitlich nicht mehr hinein'}</span></button>
                <select aria-label={`${st.places[q.id]?.name} einplanen`} value="" onChange={(e) => addToDay(trip.id, +e.target.value, q.id, defaultStay(st.places[q.id]?.type))} className="h-11 rounded-full border border-line px-3 text-sm font-semibold bg-white"><option value="" disabled>Einplanen</option>{trip.days.map((_, i) => <option key={i} value={i}>Tag {i + 1}</option>)}</select>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  )
}

function DayView({ trip, d, i, w, ready, detours, setDetours, onOpen, onDiscover }: { trip: Trip; d: DayPlan; i: number; w?: ReturnType<typeof useWeather>[string]; ready: boolean; detours: (Spot & { off: number })[] | null; setDetours: (x: (Spot & { off: number })[] | null) => void; onOpen: (id: string) => void; onDiscover: () => void }) {
  const [edit, setEdit] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const mode = MODES.find((m) => m.id === trip.mode)!
  const link = mapsLink(d.places, trip.mode, trip.base)
  const change = (fn: (l: Trip['days'][number]) => Trip['days'][number]) => patchTrip(trip.id, (t) => ({ ...t, days: t.days.map((x, k) => (k === i ? fn(x) : x)) }))
  const move = (k: number, by: number) => change((l) => { const n = [...l]; [n[k], n[k + by]] = [n[k + by], n[k]]; return n })
  const late = d.end && d.end > dayDate(trip, i, trip.to)

  function better() {
    const r = autoPlan(d.places, [frames(trip, i + 1)[i]], trip.mode, trip.base ?? null)
    // Nur die Reihenfolge ändern, keinen Ort herauswerfen
    const order = [...r.days[0], ...r.rest.map((x) => x.stop)].map((s) => ({ id: s.id, stay: s.stay }))
    setUndoable('Reihenfolge verbessert', (s) => ({ ...s, trips: s.trips.map((t) => (t.id === trip.id ? { ...t, days: t.days.map((x, k) => (k === i ? order : x)) } : t)) }))
  }
  async function findDetours() {
    setBusy(true)
    setErr(null)
    try {
      const p = d.path
      const cum = [0]
      for (let k = 1; k < p.length; k++) cum.push(cum[k - 1] + distM(p[k - 1], p[k]))
      const total = cum[cum.length - 1]
      const at = (total > 3000 ? [0.15, 0.4, 0.65, 0.9] : [0.3, 0.75]).map((f) => p[Math.max(0, cum.findIndex((c) => c >= f * total))])
      const found = (await Promise.all(at.map((c) => searchNearby(c, trip.mode === 'WALKING' ? 300 : trip.mode === 'BICYCLING' ? 600 : 1000, DETOUR_TYPES, 5)))).flat()
      const step = Math.max(1, Math.floor(p.length / 400))
      const thin = p.filter((_, k) => k % step === 0)
      const seen = new Set(trip.days.flat().map((q) => q.id))
      const out = found.filter((s) => !seen.has(s.id) && seen.add(s.id)).map((s) => ({ ...s, off: Math.min(...thin.map((q) => distM(q, s))) }))
      setDetours(out.sort((a, b) => a.off - b.off).slice(0, 8))
    } catch (e) {
      setErr(errText(e))
    } finally {
      setBusy(false)
    }
  }
  function insert(s: Spot & { off: number }) {
    const l = d.places
    let best = l.length
    let cost = Infinity
    for (let k = 0; k < l.length - 1; k++) {
      const c = distM(l[k], s) + distM(s, l[k + 1]) - distM(l[k], l[k + 1])
      if (c < cost) { cost = c; best = k + 1 }
    }
    const { off: _o, ...spot } = s
    savePlaces([spot])
    patchTrip(trip.id, (t) => ({ ...t, rest: t.rest.filter((q) => q.id !== s.id), days: t.days.map((x, n) => (n === i ? [...x.slice(0, best), { id: s.id, stay: defaultStay(s.type) }, ...x.slice(best)] : x)) }))
    setDetours(detours?.filter((x) => x.id !== s.id) ?? null)
  }

  return (
    <>
      <div>
        <h2 className="font-display text-lg font-bold">{fmtDay(dayDate(trip, i), true)}</h2>
        {w && <p className="text-sm text-ink-soft">{w.text}, {w.lo} bis {w.hi} °C{w.rain != null ? `, Regenrisiko ${w.rain} %` : ''}</p>}
        {d.places.length > 0 && <p className="text-sm text-ink-soft tabular-nums">{fmtDur(Math.round(d.travel))} {mode.verb}{d.exact ? ` · ${fmtDist(d.meters)}` : d.busy ? ' · Google rechnet…' : ''} · fertig um {fmtTime(d.end!)}</p>}
        {late && <p className="text-sm font-semibold text-danger">Das geht über dein Tagesende um {trip.to} Uhr hinaus.</p>}
      </div>
      {!d.places.length ? (
        <div className="flex flex-col gap-3 items-start"><Note>An diesem Tag ist noch nichts geplant. Öffne einen gemerkten Ort und wähle „Tag {i + 1}“, oder such dir neue Orte aus.</Note><Ghost onClick={onDiscover}><Compass size={16} aria-hidden /> Orte entdecken</Ghost></div>
      ) : (
        <ol className="flex flex-col">
          {trip.base && <li className="text-xs text-ink-soft pb-2 pl-11">Start: {trip.base.name}, {trip.from} Uhr</li>}
          {d.places.map((p, k) => {
            const r = d.rows[k]
            const leg = d.legs[k]
            const on = edit === p.id
            const status = r.status === 'zu' ? { t: `Um ${fmtTime(r.arr)} geschlossen`, c: 'text-danger font-semibold' } : r.status === 'schliesst' ? { t: 'Schließt während deines Besuchs', c: 'text-warn font-semibold' } : r.status === 'unbekannt' ? { t: 'Öffnungszeiten unbekannt', c: 'text-ink-soft' } : r.wait ? { t: `Öffnet erst um ${fmtTime(r.begin)}, ${r.wait} Min warten`, c: 'text-warn font-semibold' } : { t: 'Geöffnet', c: 'text-teal font-semibold' }
            return (
              <li key={p.id}>
                {leg.min > 0 && <p className="ml-[15px] border-l-2 border-dashed border-line pl-[27px] py-1.5 text-xs text-ink-soft tabular-nums">{fmtDur(leg.min)} {mode.verb}{leg.m ? ` · ${fmtDist(leg.m)}` : ' (geschätzt)'}</p>}
                <div className="flex items-start gap-3">
                  <span aria-hidden className="h-8 w-8 mt-1 rounded-full text-white text-sm font-semibold flex items-center justify-center shrink-0" style={{ background: dayColor(i) }}>{k + 1}</span>
                  <button type="button" onClick={() => onOpen(p.id)} className="flex-1 min-w-0 text-left py-1">
                    <span className="block text-xs text-ink-soft tabular-nums">{fmtTime(r.begin)} bis {fmtTime(r.dep)}</span>
                    <span className="block font-semibold leading-snug [overflow-wrap:anywhere]">{p.name}</span>
                    <span className={`block text-xs ${status.c}`}>{status.t}</span>
                  </button>
                  <IconBtn label={`${p.name} ändern`} aria-expanded={on} onClick={() => setEdit(on ? null : p.id)}>{on ? <X size={20} /> : <MoreHorizontal size={20} />}</IconBtn>
                </div>
                {on && (
                  <div className="ml-11 my-2 rounded-xl bg-ground p-2 flex flex-wrap items-center gap-1">
                    <IconBtn label="Früher" disabled={!k} onClick={() => move(k, -1)}><ArrowUp size={18} /></IconBtn>
                    <IconBtn label="Später" disabled={k === d.places.length - 1} onClick={() => move(k, 1)}><ArrowDown size={18} /></IconBtn>
                    <span className="flex items-center" role="group" aria-label="Aufenthalt">
                      <IconBtn label="15 Minuten kürzer" disabled={p.stay <= 15} onClick={() => change((l) => l.map((q) => (q.id === p.id ? { ...q, stay: Math.max(15, q.stay - 15) } : q)))}><Minus size={18} /></IconBtn>
                      <span className="text-sm font-semibold min-w-16 text-center tabular-nums" aria-live="polite">{fmtDur(p.stay)}</span>
                      <IconBtn label="15 Minuten länger" disabled={p.stay >= 480} onClick={() => change((l) => l.map((q) => (q.id === p.id ? { ...q, stay: Math.min(480, q.stay + 15) } : q)))}><Plus size={18} /></IconBtn>
                    </span>
                    {trip.days.length > 1 && <select aria-label="Auf anderen Tag verschieben" value={i} onChange={(e) => { addToDay(trip.id, +e.target.value, p.id, p.stay); setEdit(null) }} className="h-11 rounded-full border border-line bg-white px-3 text-sm font-semibold">{trip.days.map((_, x) => <option key={x} value={x}>Tag {x + 1}</option>)}</select>}
                    <button type="button" className="h-11 px-3 text-sm font-semibold text-danger" onClick={() => { setEdit(null); setUndoable('Aus dem Tag entfernt', (s) => ({ ...s, trips: s.trips.map((t) => (t.id === trip.id ? { ...t, days: t.days.map((x, y) => (y === i ? x.filter((q) => q.id !== p.id) : x)) } : t)) })) }}>Entfernen</button>
                  </div>
                )}
              </li>
            )
          })}
          {trip.base && d.back && <li className="ml-[15px] border-l-2 border-dashed border-line pl-[27px] py-1.5 text-xs text-ink-soft tabular-nums">{fmtDur(d.back.min)} zurück: {trip.base.name}</li>}
        </ol>
      )}
      {d.places.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {link && <a href={link} target="_blank" rel="noreferrer" className="min-h-12 px-5 rounded-full bg-teal text-white font-semibold text-[15px] flex items-center gap-2"><ExternalLink size={18} aria-hidden /> In Google Maps starten</a>}
          {d.places.length > 2 && <Ghost onClick={better}><Shuffle size={16} aria-hidden /> Reihenfolge verbessern</Ghost>}
          {d.path.length > 1 && <Ghost disabled={!ready || busy} onClick={() => void findDetours()}><RouteIcon size={16} aria-hidden /> {busy ? 'Suche…' : 'Abstecher suchen'}</Ghost>}
        </div>
      )}
      {d.places.length + (trip.base ? 2 : 0) > 11 && <p className="text-xs text-ink-soft">Google Maps übernimmt höchstens 11 Punkte. Die übrigen fehlen dort.</p>}
      {err && <Note bad>{err}</Note>}
      {detours && !detours.length && <Note>Direkt am Weg hat Google nichts Passendes gefunden.</Note>}
      {detours && detours.length > 0 && (
        <section><h3 className="font-display font-bold">Direkt an deinem Weg</h3>
          <ul className="flex flex-col divide-y divide-line">{detours.map((s) => <SpotRow key={s.id} s={s} onOpen={() => onOpen(s.id)} extra={`${fmtDist(s.off)} vom Weg`} action={<button type="button" aria-label={`${s.name} einbauen`} onClick={() => insert(s)} className="h-11 w-11 shrink-0 rounded-full bg-teal text-white flex items-center justify-center"><Plus size={20} /></button>} />)}</ul>
        </section>
      )}
    </>
  )
}

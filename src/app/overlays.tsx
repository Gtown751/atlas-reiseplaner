import { useEffect, useMemo, useRef, useState } from 'react'
import { CalendarPlus, Check, Copy, Download, ExternalLink, Link2, MapPin, Plus, Star, Trash2, Upload } from 'lucide-react'
import { distM, fetchSpot, findCity, isOpenAt, searchText } from '../atlas/geo.ts'
import type { LatLng, Mode, Spot } from '../atlas/geo.ts'
import { MODES, costLine, defaultStay, priceLabel } from '../atlas/data.ts'
import { Chip, Chips, Field, Ghost, IconBtn, Note, Overlay, Primary, inputCls } from './ui.tsx'
import { addToDay, backupJson, dayDate, get, iso, ls, patchPlace, patchTrip, removePlace, sanitize, savePlaces, set, setUndoable, toast, uid, useStore } from './store.ts'
import type { Trip } from './store.ts'
import { parseInput, srcKind } from './parse.ts'
import type { SrcKind } from './parse.ts'
import { autoPlan } from './plan.ts'
import { errText, nowAt } from './hooks.ts'
import type { DayPlan } from './hooks.ts'
import { asIcs, asText, fmtDay, saveFile } from './exporter.ts'
import { encodeTrip } from './share.ts'

const SRC: Record<SrcKind, string> = { instagram: 'Instagram', tiktok: 'TikTok', youtube: 'YouTube', maps: 'Google Maps', web: 'Webseite' }

export function ListPicker({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  const st = useStore()
  const [name, setName] = useState<string | null>(null)
  function add() {
    const n = name?.trim()
    setName(null)
    if (!n) return
    const old = st.lists.find((l) => l.name.toLowerCase() === n.toLowerCase())
    if (old) return onChange([...new Set([...value, old.id])])
    const l = { id: uid(), name: n.slice(0, 60) }
    set((s) => ({ ...s, lists: [...s.lists, l] }))
    onChange([...value, l.id])
  }
  return (
    <div className="flex flex-col gap-2">
      <span className="text-sm font-semibold">Listen</span>
      <div className="flex flex-wrap gap-2">
        {st.lists.map((l) => (
          <Chip key={l.id} on={value.includes(l.id)} onClick={() => onChange(value.includes(l.id) ? value.filter((x) => x !== l.id) : [...value, l.id])}>{l.name}</Chip>
        ))}
        {name === null ? (
          <Ghost className="min-h-10 border-dashed" onClick={() => setName('')}><Plus size={16} aria-hidden /> Neue Liste</Ghost>
        ) : (
          <form className="flex gap-2 w-full" onSubmit={(e) => { e.preventDefault(); add() }}>
            <input autoFocus aria-label="Name der neuen Liste" name="liste" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} placeholder="z. B. Cafés Paris" className={inputCls} />
            <Primary type="submit">Anlegen</Primary>
          </form>
        )}
      </div>
    </div>
  )
}

export function AddOverlay({ initial, near, onClose, onSaved }: { initial: string; near: LatLng | null; onClose: () => void; onSaved: (ids: string[]) => void }) {
  const [text, setText] = useState(initial)
  const [city, setCity] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const [hits, setHits] = useState<{ q: string; opts: Spot[]; pick: number; on: boolean }[] | null>(null)
  const [single, setSingle] = useState(false)
  const [lists, setLists] = useState<string[]>([])
  const p = useMemo(() => parseInput(text), [text])
  const ran = useRef(false)
  const social = p.srcKind === 'instagram' || p.srcKind === 'tiktok' || p.srcKind === 'youtube'

  async function run() {
    setMsg(null)
    setHits(null)
    if (!p.names.length) {
      setMsg(
        social
          ? `${SRC[p.srcKind!]} gibt den Videotext nicht weiter. Schreib den Ort dazu oder kopiere die Bildunterschrift hier hinein. Der Link wird mitgespeichert.`
          : p.shortMaps
            ? 'Dieser kurze Google-Maps-Link enthält keinen Namen. Schreib den Ortsnamen einfach dazu.'
            : 'Darin war kein Ortsname zu erkennen. Schreib jeden Ort in eine eigene Zeile.',
      )
      return
    }
    setBusy(true)
    try {
      const one = p.names.length === 1
      const c = city.trim()
      const out = await Promise.all(
        p.names.map(async (n) => {
          const opts = await searchText(c ? `${n}, ${c}` : n, one && !c && !p.src ? near : null, { max: one ? 5 : 3 })
          return { q: n, opts, pick: 0, on: opts.length > 0 }
        }),
      )
      setSingle(one)
      setHits(out)
      if (out.every((h) => !h.opts.length)) setMsg('Google hat dazu nichts gefunden. Prüfe die Schreibweise oder gib die Stadt mit an.')
    } catch (e) {
      setMsg(errText(e))
    } finally {
      setBusy(false)
    }
  }
  // Über „Teilen" geöffnet: gleich suchen
  useEffect(() => {
    // Nur bei genau einem Ort: jede Suche kostet, und ein fremder Link soll keine auslösen können
    if (initial && !ran.current && p.names.length <= 1) {
      ran.current = true
      void run()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const chosen = (hits ?? []).filter((h) => h.on && h.opts.length).map((h) => h.opts[h.pick])
  const count = new Set(chosen.map((s) => s.id)).size
  return (
    <Overlay
      title="Orte hinzufügen"
      onClose={onClose}
      footer={
        count ? (
          <Primary className="flex-1" onClick={() => {
            savePlaces(chosen, { lists, src: p.srcKind === 'maps' ? undefined : p.src })
            onSaved([...new Set(chosen.map((s) => s.id))])
          }}>
            {count === 1 ? 'Ort merken' : `${count} Orte merken`}
          </Primary>
        ) : undefined
      }
    >
      <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); void run() }}>
        <Field label="Ort, Text oder Link" hint="Ein Name, eine ganze Liste, die Bildunterschrift eines Videos oder ein Google-Maps-Link.">
          <textarea autoFocus={!initial} name="orte" rows={4} maxLength={8000} value={text} onChange={(e) => { setText(e.target.value); setHits(null); setMsg(null) }} placeholder={'Café de Flore\nSainte-Chapelle\nhttps://www.instagram.com/reel/…'} className={inputCls + ' h-auto py-3 leading-relaxed'} />
        </Field>
        <Field label="Stadt oder Land (hilft beim Finden)">
          <input name="stadt" value={city} maxLength={80} onChange={(e) => { setCity(e.target.value); setHits(null) }} placeholder="z. B. Paris" className={inputCls} />
        </Field>
        <Primary type="submit" disabled={busy || !text.trim()}>{busy ? 'Suche…' : p.names.length > 1 ? `${p.names.length} Orte suchen` : 'Ort suchen'}</Primary>
      </form>
      {msg && <Note>{msg}</Note>}
      {hits && hits.some((h) => h.opts.length) && (
        <>
          <ul className="flex flex-col divide-y divide-line" aria-label="Gefundene Orte">
            {hits.map((h, i) =>
              !h.opts.length ? (
                <li key={h.q} className="py-3 text-sm text-ink-soft">„{h.q}“ nicht gefunden</li>
              ) : (
                (single ? h.opts : [h.opts[h.pick]]).map((s, k) => {
                  const on = h.on && (!single || h.pick === k)
                  return (
                    <li key={h.q + s.id} className="flex items-center gap-1">
                      <button type="button" role="checkbox" aria-checked={on} onClick={() => setHits(hits.map((x, j) => (j !== i ? x : single ? { ...x, pick: k, on: !(x.on && x.pick === k) } : { ...x, on: !x.on })))} className="flex-1 min-w-0 flex items-center gap-3 py-3 text-left">
                        <span className={`h-6 w-6 shrink-0 rounded-lg border-2 flex items-center justify-center ${on ? 'bg-teal border-teal text-white' : 'border-ink-soft'}`}>{on && <Check size={16} aria-hidden />}</span>
                        <span className="min-w-0">
                          <span className="block font-semibold text-[15px] leading-snug">{s.name}</span>
                          <span className="block text-xs text-ink-soft truncate">{[s.type, s.address].filter(Boolean).join(' · ')}</span>
                        </span>
                      </button>
                      {!single && h.opts.length > 1 && (
                        <button type="button" onClick={() => setHits(hits.map((x, j) => (j === i ? { ...x, pick: (x.pick + 1) % x.opts.length, on: true } : x)))} className="h-11 px-2 text-xs font-semibold text-teal shrink-0">Anderer</button>
                      )}
                    </li>
                  )
                })
              ),
            )}
          </ul>
          <ListPicker value={lists} onChange={setLists} />
        </>
      )}
    </Overlay>
  )
}

export function PlaceOverlay({ id, spot, onClose, onShow }: { id: string; spot?: Spot; onClose: () => void; onShow: (s: LatLng, id: string) => void }) {
  const st = useStore()
  const saved = st.places[id]
  const [live, setLive] = useState<Spot | null>(spot ?? null)
  const [err, setErr] = useState<string | null>(null)
  const [imgBad, setImgBad] = useState(false)
  const s = saved ?? live
  const old = !saved?.fresh || Date.now() - saved.fresh > 7 * 864e5
  useEffect(() => {
    if (saved ? !old : live) return
    let off = false
    fetchSpot(id)
      .then((x) => {
        if (off) return
        setLive(x)
        if (get().places[id]) patchPlace(id, { ...x, fresh: Date.now() }, true)
      })
      .catch((e) => !off && setErr(errText(e)))
    return () => {
      off = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id])

  if (!s) return <Overlay title="Ort" onClose={onClose}>{err ? <Note bad>{err}</Note> : <div className="h-40 rounded-2xl bg-ground animate-pulse" aria-label="Lädt" />}</Overlay>
  const open = isOpenAt(s.periods, nowAt(s))
  const trip = st.trips.find((t) => t.id === st.trip)
  const inDay = trip ? trip.days.findIndex((d) => d.some((q) => q.id === id)) : -1
  const cost = costLine(s, st.persons)
  return (
    <Overlay
      title={s.name}
      onClose={onClose}
      footer={
        saved ? (
          <Ghost className="flex-1 text-danger" onClick={() => { onClose(); removePlace(id) }}><Trash2 size={16} aria-hidden /> Ort löschen</Ghost>
        ) : (
          <Primary className="flex-1" onClick={() => { savePlaces([s]); toast('Ort gemerkt') }}><Plus size={18} aria-hidden /> Ort merken</Primary>
        )
      }
    >
      {s.photo && !imgBad && <img src={s.photo} alt="" width={480} height={240} onError={() => setImgBad(true)} className="w-full h-48 object-cover rounded-2xl shrink-0" />}
      <div className="flex flex-col gap-1 text-sm">
        <p className="flex flex-wrap items-center gap-x-2 text-ink-soft">
          {s.type && <span>{s.type}</span>}
          {s.rating != null && <span className="flex items-center gap-1"><Star size={14} aria-hidden /> {s.rating.toLocaleString('de-DE')}{s.ratingCount ? ` (${s.ratingCount.toLocaleString('de-DE')})` : ''}</span>}
          {priceLabel(s) && <span>{priceLabel(s)}</span>}
        </p>
        <p className={`font-semibold ${open === undefined ? 'text-ink-soft' : open ? 'text-teal' : 'text-danger'}`}>{open === undefined ? 'Öffnungszeiten unbekannt' : open ? 'Jetzt geöffnet' : 'Jetzt geschlossen'}</p>
        {cost && <p className="text-ink-soft">{cost}</p>}
        {s.address && <p className="text-ink-soft">{s.address}</p>}
      </div>
      {s.summary && <p className="text-[15px] leading-relaxed">{s.summary}</p>}
      <div className="flex flex-wrap gap-2">
        <Ghost onClick={() => onShow(s, id)}><MapPin size={16} aria-hidden /> Auf der Karte</Ghost>
        {s.mapsUrl && <a href={s.mapsUrl} target="_blank" rel="noreferrer" className="min-h-11 px-4 rounded-full border border-line font-semibold text-sm flex items-center gap-2"><ExternalLink size={16} aria-hidden /> Google Maps</a>}
        {saved?.src && <a href={saved.src} target="_blank" rel="noreferrer" className="min-h-11 px-4 rounded-full border border-line font-semibold text-sm flex items-center gap-2"><Link2 size={16} aria-hidden /> Quelle: {SRC[srcKind(saved.src)]}</a>}
      </div>
      {trip && (
        <div className="flex flex-col gap-2">
          <span className="text-sm font-semibold">{inDay >= 0 ? `In „${trip.name}“` : `Zu „${trip.name}“ hinzufügen`}</span>
          <Chips label="Reisetag wählen">
            {trip.days.map((_, i) => (
              <Chip key={i} on={inDay === i} onClick={() => {
                if (inDay === i) return patchTrip(trip.id, (t) => ({ ...t, days: t.days.map((d) => d.filter((q) => q.id !== id)) }))
                if (!saved) savePlaces([s])
                addToDay(trip.id, i, id, trip.days[inDay]?.find((q) => q.id === id)?.stay ?? defaultStay(s.type))
              }}>Tag {i + 1} · {fmtDay(dayDate(trip, i))}</Chip>
            ))}
          </Chips>
        </div>
      )}
      {saved && (
        <>
          <ListPicker value={saved.lists} onChange={(v) => patchPlace(id, { lists: v })} />
          <Field label="Notiz">
            <textarea name="notiz" rows={2} maxLength={1000} value={saved.note ?? ''} onChange={(e) => patchPlace(id, { note: e.target.value || undefined })} placeholder="Warum hast du dir das gemerkt?" className={inputCls + ' h-auto py-3'} />
          </Field>
          <label className="flex items-center gap-3 min-h-11 text-sm font-semibold">
            <input type="checkbox" checked={!!saved.visited} onChange={(e) => patchPlace(id, { visited: e.target.checked || undefined })} className="h-5 w-5 accent-[hsl(var(--teal))]" /> Schon besucht
          </label>
        </>
      )}
      {s.hours && (
        <div className="text-sm">
          <h3 className="font-semibold mb-1">Öffnungszeiten</h3>
          <ul className="text-ink-soft grid gap-0.5 tabular-nums">{s.hours.map((h) => <li key={h}>{h}</li>)}</ul>
        </div>
      )}
      {err && <Note bad>{err}</Note>}
    </Overlay>
  )
}

export const frames = (t: Pick<Trip, 'start' | 'from' | 'to'>, n: number) =>
  Array.from({ length: n }, (_, i) => ({ start: dayDate(t, i, t.from), end: dayDate(t, i, t.to) }))

export function planTrip(t: Trip, ids: string[]): Trip {
  const { places } = get()
  const stay = new Map(t.days.flat().map((q) => [q.id, q.stay]))
  const stops = [...new Set(ids)].flatMap((id) => (places[id] ? [{ ...places[id], stay: stay.get(id) ?? defaultStay(places[id].type) }] : []))
  const r = autoPlan(stops, frames(t, t.days.length), t.mode, t.base ?? null)
  return { ...t, days: r.days.map((d) => d.map((s) => ({ id: s.id, stay: s.stay }))), rest: r.rest.map((x) => ({ id: x.stop.id, why: x.why })) }
}

export function TripOverlay({ trip, near, onClose, onDone }: { trip?: Trip; near: string; onClose: () => void; onDone: (id: string) => void }) {
  const st = useStore()
  const today = iso(new Date())
  const [city, setCity] = useState(trip?.city ?? near)
  const [name, setName] = useState(trip?.name ?? '')
  const [start, setStart] = useState(trip?.start ?? today)
  const [n, setN] = useState(trip?.days.length ?? 3)
  const [from, setFrom] = useState(trip?.from ?? '10:00')
  const [to, setTo] = useState(trip?.to ?? '20:00')
  const [mode, setMode] = useState<Mode>(trip?.mode ?? 'WALKING')
  const [baseQ, setBaseQ] = useState(trip?.base?.name ?? '')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [draft, setDraft] = useState<Trip | null>(null)
  const [pick, setPick] = useState<Set<string>>(new Set())
  const [list, setList] = useState<string | null>(null)

  const nearby = useMemo(
    () => (draft ? Object.values(st.places).filter((p) => distM(p, draft.center) < 60000).sort((a, b) => distM(a, draft.center) - distM(b, draft.center)) : []),
    [draft, st.places],
  )

  async function next() {
    setErr(null)
    if (!city.trim()) return setErr('Gib ein Reiseziel ein.')
    if (!start) return setErr('Wähle den ersten Reisetag.')
    if (to <= from) return setErr('Das Tagesende muss nach dem Start liegen.')
    setBusy(true)
    try {
      let center = trip?.center
      let label = trip?.city ?? ''
      if (!trip || city.trim() !== trip.city) {
        const c = await findCity(city.trim())
        if (!c) return setErr(`„${city}“ wurde nicht gefunden.`)
        center = c.center
        label = c.name
      }
      let base = trip?.base
      if (!baseQ.trim()) base = undefined
      else if (baseQ.trim() !== trip?.base?.name) {
        const [b] = await searchText(`${baseQ.trim()}, ${label}`, center!, { max: 1 })
        if (!b) return setErr(`Die Unterkunft „${baseQ}“ wurde nicht gefunden. Versuch es mit der Adresse oder lass das Feld leer.`)
        if (distM(b, center!) > 100000) return setErr(`Google findet „${b.name}“ nur weit weg von ${label}. Gib die genaue Adresse ein.`)
        base = { id: b.id, name: b.name, lat: b.lat, lng: b.lng }
      }
      const keep = trip?.days ?? []
      const t: Trip = {
        id: trip?.id ?? uid(), name: name.trim() || label, city: label, center: center!, start, from, to, mode, base,
        days: Array.from({ length: n }, (_, i) => keep[i] ?? []),
        rest: [...(trip?.rest ?? []), ...keep.slice(n).flat().map((q) => ({ id: q.id, why: 'zeit' as const }))],
      }
      if (trip) {
        patchTrip(trip.id, () => t)
        toast('Reise geändert')
        return onDone(t.id)
      }
      setPick(new Set(Object.values(st.places).filter((p) => !p.visited && distM(p, t.center) < 60000).map((p) => p.id)))
      setDraft(t)
    } catch (e) {
      setErr(errText(e))
    } finally {
      setBusy(false)
    }
  }

  function create() {
    if (get().trips.some((x) => x.id === draft!.id)) return // Doppeltipp
    const t = planTrip(draft!, [...pick])
    set((s) => ({ ...s, trips: [t, ...s.trips], trip: t.id }))
    onDone(t.id)
  }

  if (draft) {
    const shown = list ? nearby.filter((p) => p.lists.includes(list)) : nearby
    const lists = st.lists.filter((l) => nearby.some((p) => p.lists.includes(l.id)))
    return (
      <Overlay title={`Orte für ${draft.name}`} onClose={onClose} footer={<><Ghost onClick={() => setDraft(null)}>Zurück</Ghost><Primary className="flex-1" onClick={create}>{pick.size ? `${pick.size} ${pick.size === 1 ? 'Ort' : 'Orte'} einplanen` : 'Leere Reise anlegen'}</Primary></>}>
        {!nearby.length ? (
          <Note>Du hast bei {draft.city} noch keine Orte gemerkt. Leg die Reise trotzdem an und füge danach unter „Entdecken“ Orte hinzu.</Note>
        ) : (
          <>
            <p className="text-sm text-ink-soft">ATLAS verteilt die Orte auf {n} {n === 1 ? 'Tag' : 'Tage'}: kurze Wege, Öffnungszeiten und Essenszeiten zählen mit.</p>
            {lists.length > 0 && (
              <Chips label="Nach Liste filtern">
                <Chip on={!list} onClick={() => setList(null)}>Alle</Chip>
                {lists.map((l) => <Chip key={l.id} on={list === l.id} onClick={() => setList(l.id)}>{l.name}</Chip>)}
              </Chips>
            )}
            <button type="button" className="self-start text-sm font-semibold text-teal min-h-11" onClick={() => {
              const all = shown.every((p) => pick.has(p.id))
              const x = new Set(pick)
              shown.forEach((p) => (all ? x.delete(p.id) : x.add(p.id)))
              setPick(x)
            }}>{shown.every((p) => pick.has(p.id)) ? 'Keinen auswählen' : 'Alle auswählen'}</button>
            <ul className="flex flex-col divide-y divide-line -mt-3">
              {shown.map((p) => (
                <li key={p.id}>
                  <label className="flex items-center gap-3 min-h-14 py-2">
                    <input type="checkbox" checked={pick.has(p.id)} onChange={() => { const x = new Set(pick); if (!x.delete(p.id)) x.add(p.id); setPick(x) }} className="h-5 w-5 shrink-0 accent-[hsl(var(--teal))]" />
                    <span className="min-w-0"><span className="block font-semibold text-[15px] leading-snug">{p.name}</span><span className="block text-xs text-ink-soft truncate">{p.type}</span></span>
                  </label>
                </li>
              ))}
            </ul>
          </>
        )}
      </Overlay>
    )
  }

  return (
    <Overlay title={trip ? 'Reise bearbeiten' : 'Neue Reise'} onClose={onClose} footer={
      <>
        {trip && <Ghost className="text-danger" onClick={() => {
          onClose()
          setUndoable(`„${trip.name}“ gelöscht`, (s) => { const trips = s.trips.filter((t) => t.id !== trip.id); return { ...s, trips, trip: trips[0]?.id ?? null } })
        }}>Löschen</Ghost>}
        <Primary className="flex-1" disabled={busy} onClick={() => void next()}>{busy ? 'Prüfe…' : trip ? 'Speichern' : 'Weiter zu den Orten'}</Primary>
      </>
    }>
      <Field label="Reiseziel"><input name="ziel" value={city} maxLength={80} onChange={(e) => setCity(e.target.value)} placeholder="z. B. Paris" className={inputCls} /></Field>
      <Field label="Name (freiwillig)"><input name="reisename" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} placeholder={city || 'z. B. Osterurlaub'} className={inputCls} /></Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Erster Tag"><input type="date" name="start" value={start} onChange={(e) => setStart(e.target.value)} className={inputCls} /></Field>
        <Field label="Wie viele Tage?">
          <select name="tage" value={n} onChange={(e) => setN(+e.target.value)} className={inputCls}>{Array.from({ length: 14 }, (_, i) => <option key={i} value={i + 1}>{i + 1} {i ? 'Tage' : 'Tag'}</option>)}</select>
        </Field>
        <Field label="Tag beginnt"><input type="time" name="von" value={from} onChange={(e) => e.target.value && setFrom(e.target.value)} className={inputCls} /></Field>
        <Field label="Tag endet"><input type="time" name="bis" value={to} onChange={(e) => e.target.value && setTo(e.target.value)} className={inputCls} /></Field>
      </div>
      <ModePicker mode={mode} setMode={setMode} />
      <Field label="Unterkunft (freiwillig)" hint="Jeder Tag startet und endet dann dort."><input name="unterkunft" value={baseQ} maxLength={200} onChange={(e) => setBaseQ(e.target.value)} placeholder="Hotelname oder Adresse" className={inputCls} /></Field>
      {err && <Note bad>{err}</Note>}
    </Overlay>
  )
}

export function ModePicker({ mode, setMode }: { mode: Mode; setMode: (m: Mode) => void }) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-sm font-semibold">Unterwegs</span>
      <div role="group" aria-label="Fortbewegung" className="grid grid-cols-4 gap-1 p-1 rounded-xl border border-line">
        {MODES.map((m) => <button key={m.id} type="button" aria-pressed={mode === m.id} onClick={() => setMode(m.id)} className={`h-11 rounded-lg text-sm ${mode === m.id ? 'bg-teal text-white font-semibold' : 'text-ink-soft'}`}>{m.label}</button>)}
      </div>
    </div>
  )
}

export function ShareOverlay({ trip, days, onClose }: { trip: Trip; days: DayPlan[]; onClose: () => void }) {
  const [link, setLink] = useState('')
  const [copied, setCopied] = useState('')
  const [err, setErr] = useState<string | null>(null)
  useEffect(() => {
    encodeTrip({
      name: trip.name, city: trip.city, center: trip.center, start: trip.start, from: trip.from, to: trip.to, mode: trip.mode,
      days: days.map((d) => d.places.map((p) => ({ id: p.id, name: p.name, lat: p.lat, lng: p.lng, stay: p.stay }))),
    }).then((c) => setLink(location.origin + location.pathname + '#r=' + c)).catch((e) => setErr(errText(e)))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trip])
  async function copy(what: string, text: string) {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(what)
    } catch {
      setErr('Kopieren ist hier gesperrt. Markiere den Link unten und kopiere ihn von Hand.')
    }
  }
  return (
    <Overlay title="Reise teilen" onClose={onClose}>
      <p className="text-sm text-ink-soft">Wer den Link öffnet, sieht eine Kopie deines Plans mit Google-Maps-Routen, auch ohne eigenen Google-Schlüssel. Spätere Änderungen kommen dort nicht an. Notizen und Unterkunft werden nicht mitgeschickt.</p>
      <Primary disabled={!link} onClick={async () => {
        if (navigator.share) {
          try {
            await navigator.share({ title: trip.name, url: link })
            return
          } catch (e) {
            if ((e as Error).name === 'AbortError') return
          }
        }
        void copy('link', link)
      }}><Link2 size={18} aria-hidden /> {copied === 'link' ? 'Link kopiert' : 'Link teilen'}</Primary>
      <Ghost onClick={() => copy('text', asText(trip, days))}>{copied === 'text' ? <Check size={16} aria-hidden /> : <Copy size={16} aria-hidden />} {copied === 'text' ? 'Plan kopiert' : 'Plan als Text kopieren'}</Ghost>
      <Ghost onClick={() => void saveFile('atlas-reise.ics', 'text/calendar', asIcs(trip, days))}><CalendarPlus size={16} aria-hidden /> In den Kalender übernehmen</Ghost>
      {link && <input readOnly aria-label="Link zur Reise" value={link} onFocus={(e) => e.target.select()} className={inputCls + ' text-sm text-ink-soft'} />}
      {err && <Note bad>{err}</Note>}
    </Overlay>
  )
}

export function InstallHelp({ prompt }: { prompt: any }) {
  const ua = navigator.userAgent
  const ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)
  if (matchMedia('(display-mode: standalone)').matches || (navigator as any).standalone) return <p className="text-sm text-ink-soft">ATLAS ist auf diesem Gerät installiert.</p>
  if (prompt) return <Primary onClick={() => prompt.prompt()}><Download size={18} aria-hidden /> ATLAS installieren</Primary>
  return (
    <ol className="list-decimal pl-5 text-sm text-ink-soft flex flex-col gap-1">
      {ios ? (
        <>
          <li>Diese Seite in Safari öffnen.</li>
          <li>Unten auf „Teilen“ tippen, dann „Zum Home-Bildschirm“.</li>
          <li>ATLAS vom Home-Bildschirm starten und dort einrichten. Die App hat auf dem iPhone einen eigenen Speicher. Schon gemerkte Orte nimmst du mit einer Sicherung mit.</li>
          <li>Ohne Installation kann Safari deine Orte löschen, wenn du ATLAS länger nicht öffnest.</li>
        </>
      ) : (
        <>
          <li>Diese Seite in Chrome öffnen.</li>
          <li>Oben rechts auf die drei Punkte tippen, dann „App installieren“ oder „Zum Startbildschirm“.</li>
          <li>Danach taucht ATLAS auf Android im Teilen-Menü auf, zum Beispiel in Instagram und Google Maps.</li>
        </>
      )}
    </ol>
  )
}

export function BackupButtons() {
  const file = useRef<HTMLInputElement>(null)
  const [err, setErr] = useState<string | null>(null)
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-2">
        <Ghost onClick={() => void saveFile(`atlas-sicherung-${iso(new Date())}.json`, 'application/json', backupJson())}><Download size={16} aria-hidden /> Sicherung speichern</Ghost>
        <Ghost onClick={() => file.current?.click()}><Upload size={16} aria-hidden /> Sicherung einlesen</Ghost>
        <input ref={file} type="file" accept=".json,application/json" className="hidden" aria-label="Sicherungsdatei" onChange={async (e) => {
          const f = e.target.files?.[0]
          e.target.value = ''
          setErr(null)
          if (!f) return
          if (f.size > 4e6) return setErr('Die Datei ist zu groß für eine ATLAS-Sicherung.')
          try {
            const n = sanitize(JSON.parse(await f.text()))
            if (!n) throw 0
            // Zusammenführen statt ersetzen: vorhandene Orte und Reisen bleiben
            setUndoable('Sicherung eingelesen', (s) => {
              const places = { ...n.places, ...s.places }
              const lists = [...s.lists, ...n.lists.filter((l) => !s.lists.some((x) => x.id === l.id))]
              const trips = [...s.trips, ...n.trips.filter((t) => !s.trips.some((x) => x.id === t.id))]
              return { ...s, places, lists, trips, trip: s.trip ?? n.trip, center: s.center ?? n.center, city: s.city || n.city }
            })
          } catch {
            setErr('Das ist keine lesbare ATLAS-Sicherung.')
          }
        }} />
      </div>
      {err && <Note bad>{err}</Note>}
    </div>
  )
}

export function SettingsOverlay({ onClose, onKey, prompt }: { onClose: () => void; onKey: () => void; prompt: any }) {
  const st = useStore()
  return (
    <Overlay title="Einstellungen" onClose={onClose}>
      <section className="flex flex-col gap-2"><h3 className="font-semibold">Auf dem Handy installieren</h3><InstallHelp prompt={prompt} /></section>
      <section className="flex flex-col gap-2"><h3 className="font-semibold">Deine Daten</h3><p className="text-sm text-ink-soft">Orte und Reisen liegen nur in diesem Browser. Speichere ab und zu eine Sicherung.</p><BackupButtons /></section>
      {st.lists.length > 0 && (
        <section className="flex flex-col gap-1">
          <h3 className="font-semibold">Listen</h3>
          <ul className="divide-y divide-line">
            {st.lists.map((l) => (
              <li key={l.id} className="flex items-center gap-2 py-1">
                <input aria-label={`Name der Liste ${l.name}`} defaultValue={l.name} maxLength={60} onBlur={(e) => { const v = e.target.value.trim(); if (v) set((s) => ({ ...s, lists: s.lists.map((x) => (x.id === l.id ? { ...x, name: v } : x)) })); else e.target.value = l.name }} className="flex-1 min-w-0 h-11 rounded-lg px-2 text-[15px] hover:bg-ground" />
                <IconBtn label={`Liste ${l.name} löschen`} onClick={() => setUndoable(`Liste „${l.name}“ gelöscht, die Orte bleiben`, (s) => ({ ...s, lists: s.lists.filter((x) => x.id !== l.id), places: Object.fromEntries(Object.entries(s.places).map(([k, p]) => [k, { ...p, lists: p.lists.filter((x) => x !== l.id) }])) }))}><Trash2 size={18} /></IconBtn>
              </li>
            ))}
          </ul>
        </section>
      )}
      <section className="flex flex-col gap-2 items-start"><h3 className="font-semibold">Google-Schlüssel</h3><p className="text-sm text-ink-soft">{ls('atlas.key') ? 'Ein Schlüssel ist gespeichert.' : 'Kein Schlüssel gespeichert.'} Er bleibt in diesem Browser.</p><Ghost onClick={onKey}>Schlüssel ändern</Ghost></section>
      <p className="text-xs text-ink-soft">Karte, Orte, Öffnungszeiten und Wege: Google. Wetter: <a className="underline" href="https://open-meteo.com/" target="_blank" rel="noreferrer">Open-Meteo</a>. Alle Angaben können abweichen.</p>
    </Overlay>
  )
}

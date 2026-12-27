// Alles, was der Nutzer sammelt und plant. Bleibt im Browser dieses Geräts.
import { useSyncExternalStore } from 'react'
import type { LatLng, Mode, Spot } from '../atlas/geo.ts'
import type { Group } from '../atlas/data.ts'
import { safeUrl } from './parse.ts'

export type Place = Spot & { lists: string[]; note?: string; src?: string; added: number; visited?: boolean; fresh?: number }
export type List = { id: string; name: string }
export type TripStop = { id: string; stay: number }
export type Base = { id: string; name: string; lat: number; lng: number }
export type Trip = {
  id: string
  name: string
  city: string
  center: LatLng
  start: string
  from: string
  to: string
  mode: Mode
  base?: Base
  days: TripStop[][]
  rest: { id: string; why: 'zu' | 'zeit' }[]
}
export type State = {
  v: 2
  places: Record<string, Place>
  lists: List[]
  trips: Trip[]
  trip: string | null
  persons: number
  group: Group
  center: LatLng | null
  city: string
}

const KEY = 'atlas.v2'
const EMPTY: State = { v: 2, places: {}, lists: [], trips: [], trip: null, persons: 2, group: 'paar', center: null, city: '' }

export function ls(k: string, v?: string | null): string | null {
  try {
    if (v === undefined) return localStorage.getItem(k)
    if (v === null) localStorage.removeItem(k)
    else localStorage.setItem(k, v)
  } catch {
    if (typeof v === 'string') saveFailed = true
    return null
  }
  if (typeof v === 'string') saveFailed = false
  return null
}
let saveFailed = false

export const uid = () => Math.random().toString(36).slice(2, 10)

const isNum = (n: unknown, lo: number, hi: number): n is number => typeof n === 'number' && Number.isFinite(n) && n >= lo && n <= hi
const s = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : undefined)

// Prüft gespeicherte Daten und eingelesene Sicherungen. Kaputte Einträge fallen heraus.
export function sanitize(x: any): State | null {
  if (!x || typeof x !== 'object' || x.v !== 2 || typeof x.places !== 'object') return null
  const lists: List[] = (Array.isArray(x.lists) ? x.lists : []).filter((l: any) => s(l?.id, 40) && s(l?.name, 60)).map((l: any) => ({ id: s(l.id, 40)!, name: s(l.name, 60)! }))
  const lid = new Set(lists.map((l) => l.id))
  const places: Record<string, Place> = {}
  for (const p of Object.values(x.places ?? {}) as any[]) {
    if (!p || !s(p.id, 300) || p.id in {} || !s(p.name, 300) || !isNum(p.lat, -90, 90) || !isNum(p.lng, -180, 180)) continue
    const periods = Array.isArray(p.periods)
      ? p.periods.filter((q: any) => Array.isArray(q?.o) && q.o.length === 3 && q.o.every((n: any) => isNum(n, 0, 59)) && (q.c === null || (Array.isArray(q.c) && q.c.length === 3 && q.c.every((n: any) => isNum(n, 0, 59)))))
      : undefined
    places[p.id] = {
      id: p.id, name: p.name.slice(0, 300), lat: p.lat, lng: p.lng,
      address: s(p.address, 300), type: s(p.type, 80), cat: s(p.cat, 12) as Place['cat'], tz: isNum(p.tz, -900, 900) ? p.tz : undefined,
      rating: isNum(p.rating, 0, 5) ? p.rating : undefined, ratingCount: isNum(p.ratingCount, 0, 1e9) ? p.ratingCount : undefined,
      priceLevel: s(p.priceLevel, 40), priceFrom: isNum(p.priceFrom, 0, 1e7) ? p.priceFrom : undefined, priceTo: isNum(p.priceTo, 0, 1e7) ? p.priceTo : undefined, currency: s(p.currency, 5),
      photo: safeUrl(p.photo) ?? undefined, mapsUrl: safeUrl(p.mapsUrl), summary: s(p.summary, 1000),
      hours: Array.isArray(p.hours) ? p.hours.filter((h: any) => typeof h === 'string').slice(0, 7) : undefined,
      periods: periods?.length ? periods : undefined,
      lists: Array.isArray(p.lists) ? p.lists.filter((l: any) => lid.has(l)) : [],
      note: s(p.note, 1000), src: safeUrl(p.src), added: isNum(p.added, 0, 1e15) ? p.added : Date.now(), visited: p.visited === true || undefined,
      fresh: isNum(p.fresh, 0, 1e15) ? p.fresh : undefined,
    }
  }
  const hhmm = (v: unknown, fb: string) => (typeof v === 'string' && /^\d\d:\d\d$/.test(v) ? v : fb)
  const trips: Trip[] = (Array.isArray(x.trips) ? x.trips : [])
    .filter((t: any) => s(t?.id, 40) && typeof t.start === 'string' && /^\d{4}-\d\d-\d\d$/.test(t?.start) && isNum(t?.center?.lat, -90, 90) && isNum(t?.center?.lng, -180, 180) && Array.isArray(t.days))
    .map((t: any) => {
      // Jeder Ort höchstens einmal je Reise, und nur wenn es ihn wirklich gibt
      const seen = new Set<string>()
      const once = (q: any) => typeof q?.id === 'string' && Object.hasOwn(places, q.id) && !seen.has(q.id) && !!seen.add(q.id)
      return {
      id: t.id, name: s(t.name, 80) || 'Reise', city: s(t.city, 80) ?? '', center: { lat: t.center.lat, lng: t.center.lng }, start: t.start,
      from: hhmm(t.from, '10:00'), to: hhmm(t.to, '20:00'), mode: ['WALKING', 'BICYCLING', 'TRANSIT', 'DRIVING'].includes(t.mode) ? t.mode : 'WALKING',
      base: t.base && s(t.base.id, 300) && isNum(t.base.lat, -90, 90) && isNum(t.base.lng, -180, 180) ? { id: t.base.id, name: s(t.base.name, 200) ?? 'Unterkunft', lat: t.base.lat, lng: t.base.lng } : undefined,
      days: t.days.slice(0, 14).map((d: any) => (Array.isArray(d) ? d : []).filter(once).map((q: any) => ({ id: q.id, stay: isNum(q.stay, 0, 720) ? q.stay : 60 }))),
      rest: (Array.isArray(t.rest) ? t.rest : []).filter(once).map((q: any) => ({ id: q.id, why: q.why === 'zu' ? 'zu' : 'zeit' })),
      }
    })
  return {
    v: 2, places, lists, trips,
    trip: trips.some((t) => t.id === x.trip) ? x.trip : (trips[0]?.id ?? null),
    persons: isNum(x.persons, 1, 30) ? x.persons : 2,
    group: ['allein', 'paar', 'familie', 'freunde'].includes(x.group) ? x.group : 'paar',
    center: isNum(x.center?.lat, -90, 90) && isNum(x.center?.lng, -180, 180) ? { lat: x.center.lat, lng: x.center.lng } : null,
    city: s(x.city, 80) ?? '',
  }
}

function load(): State {
  try {
    const cur = sanitize(JSON.parse(ls(KEY) ?? 'null'))
    if (cur) return cur
  } catch {
    // unlesbar: neu beginnen
  }
  // Orte aus dem bisherigen ATLAS einmalig übernehmen (dort bleibt alles erhalten)
  try {
    const old = JSON.parse(ls('atlas.v1') ?? 'null')
    if (old?.stops) {
      const places = Object.fromEntries(old.stops.map((p: any) => [p.id, { ...p, lists: [], added: Date.now() }]))
      return sanitize({ ...EMPTY, places, center: old.center, city: old.cityName, persons: old.persons, group: old.group }) ?? EMPTY
    }
  } catch {
    // nichts zu übernehmen
  }
  return EMPTY
}

let state = load()
let undoState: { state: State; text: string } | null = null
let undoTimer: ReturnType<typeof setTimeout> | undefined
const subs = new Set<() => void>()
const emit = () => subs.forEach((f) => f())
const sub = (f: () => void) => {
  subs.add(f)
  return () => void subs.delete(f)
}

export const get = () => state
// still = Nachladen im Hintergrund, beendet kein angebotenes „Rückgängig"
export function set(fn: (s: State) => State, still = false) {
  const next = fn(state)
  if (next === state) return
  state = next
  // Rückgängig stellt den ganzen Stand her und würde neuere Änderungen mitnehmen
  if (!still && canUndo) undoState = null
  ls(KEY, JSON.stringify(state))
  emit()
}
// Ändern mit „Rückgängig" für einige Sekunden
export function setUndoable(text: string, fn: (s: State) => State) {
  const before = state
  set(fn)
  toast(text, before)
}
export function toast(text: string, before?: State) {
  undoState = { state: before ?? state, text }
  canUndo = !!before
  clearTimeout(undoTimer)
  undoTimer = setTimeout(() => {
    undoState = null
    emit()
  }, before ? 7000 : 3500)
  emit()
}
let canUndo = false
export function undo() {
  const back = undoState?.state
  if (back && canUndo) set(() => back)
  undoState = null
  emit()
}
let toastSnap: { text: string; undo: boolean } | null = null
export function useToast() {
  return useSyncExternalStore(sub, () => {
    if (!undoState) return (toastSnap = null)
    if (toastSnap?.text !== undoState.text || toastSnap.undo !== canUndo) toastSnap = { text: undoState.text, undo: canUndo }
    return toastSnap
  })
}
export const useSaveFailed = () => useSyncExternalStore(sub, () => saveFailed)
export const useStore = () => useSyncExternalStore(sub, () => state)

// Zweites Fenster: Änderungen übernehmen statt überschreiben
if (typeof window !== 'undefined')
  window.addEventListener('storage', (e) => {
    if (e.key !== KEY || !e.newValue) return
    try {
      const n = sanitize(JSON.parse(e.newValue))
      if (n) {
        state = n
        if (canUndo) undoState = null
        emit()
      }
    } catch {
      // ignorieren
    }
  })

export function savePlaces(list: Spot[], extra: { lists?: string[]; src?: string } = {}) {
  set((st) => {
    const places = { ...st.places }
    for (const p of list) {
      const old = places[p.id]
      places[p.id] = {
        ...old, ...p,
        lists: [...new Set([...(old?.lists ?? []), ...(extra.lists ?? [])])],
        src: extra.src ?? old?.src,
        added: old?.added ?? Date.now(),
        fresh: Date.now(),
      }
    }
    return { ...st, places }
  })
}

export function removePlace(id: string) {
  setUndoable(`„${state.places[id]?.name ?? 'Ort'}“ gelöscht`, (st) => {
    const places = { ...st.places }
    delete places[id]
    return { ...st, places, trips: st.trips.map((t) => ({ ...t, days: t.days.map((d) => d.filter((q) => q.id !== id)), rest: t.rest.filter((q) => q.id !== id) })) }
  })
}

// Google kann einem Ort eine neue ID geben. In ATLAS bleibt die alte, sonst fällt er aus der Reise.
export const patchPlace = (id: string, p: Partial<Place>, still = false) => set((st) => (Object.hasOwn(st.places, id) ? { ...st, places: { ...st.places, [id]: { ...st.places[id], ...p, id } } } : st), still)
// Fotoadressen enthalten den Google-Schlüssel und gehören nicht in eine Datei
export const backupJson = () => JSON.stringify({ ...state, places: Object.fromEntries(Object.entries(state.places).map(([k, p]) => [k, { ...p, photo: undefined }])) })
export const patchTrip = (id: string, fn: (t: Trip) => Trip) => set((st) => ({ ...st, trips: st.trips.map((t) => (t.id === id ? fn(t) : t)) }))

export function addToDay(tripId: string, day: number, id: string, stay: number) {
  patchTrip(tripId, (t) => ({
    ...t,
    rest: t.rest.filter((q) => q.id !== id),
    days: t.days.map((d, i) => (i === day ? [...d.filter((q) => q.id !== id), { id, stay }] : d.filter((q) => q.id !== id))),
  }))
}

export const dayDate = (t: Pick<Trip, 'start'>, i: number, hhmm = '12:00') => {
  const [y, m, d] = t.start.split('-').map(Number)
  const [h, mi] = hhmm.split(':').map(Number)
  return new Date(y, m - 1, d + i, h, mi)
}
export const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

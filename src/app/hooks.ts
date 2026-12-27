import { useEffect, useMemo, useState } from 'react'
import { computeRoute } from '../atlas/geo.ts'
import type { LatLng, Spot } from '../atlas/geo.ts'
import { estMin, schedule } from './plan.ts'
import type { Row } from './plan.ts'
import { dayDate, iso } from './store.ts'
import type { Place, State, Trip } from './store.ts'

export const DAY_COLORS = ['#0E6B5A', '#C2410C', '#1D4ED8', '#A21CAF', '#8A5A00', '#334155', '#BE123C']
export const dayColor = (i: number) => DAY_COLORS[i % DAY_COLORS.length]

export function errText(e: unknown): string {
  const m = e instanceof Error ? e.message : String(e)
  if (/not (been )?(used|enabled)|SERVICE_DISABLED|has not been used/i.test(m)) return 'Eine Google-Schnittstelle ist für deinen Schlüssel nicht freigeschaltet (Places API (New) oder Routes API). Google meldet: ' + m.slice(0, 300)
  if (/PERMISSION_DENIED|referer|referrer|API key/i.test(m)) return 'Google hat die Anfrage abgelehnt. Prüfe die Einschränkungen deines Schlüssels. Google meldet: ' + m.slice(0, 300)
  if (/RESOURCE_EXHAUSTED|quota|OVER_QUERY/i.test(m)) return 'Das Google-Limit ist für heute erreicht. Versuch es später noch einmal.'
  return m.slice(0, 300)
}

export function useMedia(q: string) {
  const [on, setOn] = useState(() => matchMedia(q).matches)
  useEffect(() => {
    const m = matchMedia(q)
    const f = () => setOn(m.matches)
    m.addEventListener('change', f)
    return () => m.removeEventListener('change', f)
  }, [q])
  return on
}

// Uhrzeit am Ort, nicht auf dem Handy: wichtig bei Reisen in andere Zeitzonen
export const nowAt = (s: Pick<Spot, 'tz'>) => (s.tz == null ? new Date() : new Date(Date.now() + (s.tz + new Date().getTimezoneOffset()) * 60000))

export type DayPlan = {
  places: (Place & { stay: number })[]
  legs: { min: number; m: number }[] // Weg zu Stopp i, legs[0] = von der Unterkunft
  back: { min: number; m: number } | null
  path: LatLng[]
  exact: boolean
  busy: boolean
  rows: Row[]
  end: Date | null
  travel: number
  meters: number
}
type Cached = { legs: { durationMin: number; distanceM: number }[]; path: LatLng[] }
const cache = new Map<string, Cached | 'error'>()

export function useDayPlans(st: State, trip: Trip | null, ready: boolean): { days: DayPlan[]; error: string | null } {
  const [, tick] = useState(0)
  const [error, setError] = useState<string | null>(null)

  const inputs = useMemo(() => {
    if (!trip) return []
    return trip.days.map((d, i) => {
      const places = d.flatMap((q) => (st.places[q.id] ? [{ ...st.places[q.id], stay: q.stay }] : []))
      const pts = [...(trip.base ? [{ ...trip.base, stay: 0 }] : []), ...places.map((p) => ({ lat: p.lat, lng: p.lng, stay: p.stay })), ...(trip.base && places.length ? [{ ...trip.base, stay: 0 }] : [])]
      let start = dayDate(trip, i, trip.from)
      // Google kennt Fahrpläne nur rund 100 Tage voraus: gleichen Wochentag nehmen
      if (trip.mode === 'TRANSIT') while (start.getTime() > Date.now() + 90 * 864e5) start = new Date(start.getTime() - 7 * 864e5)
      // Abfahrt in der Zeit des Reiseziels, nicht des Handys
      const tz = places.find((p) => p.tz != null)?.tz
      if (trip.mode === 'TRANSIT' && tz != null) start = new Date(start.getTime() - (tz + start.getTimezoneOffset()) * 60000)
      const key = JSON.stringify([trip.mode, pts.map((p) => [p.lat.toFixed(5), p.lng.toFixed(5)]), trip.mode === 'TRANSIT' ? [start.getTime(), pts.map((p) => p.stay)] : 0])
      return { places, pts, start, key }
    })
  }, [st.places, trip])

  const want = inputs.map((x) => x.key).join('|')
  useEffect(() => {
    if (!ready || !trip) return
    let off = false
    const t = setTimeout(async () => {
      setError(null)
      for (const x of inputs) {
        if (off) return
        if (x.pts.length < 2 || (cache.has(x.key) && cache.get(x.key) !== 'error')) continue
        try {
          const r = await computeRoute(x.pts, trip.mode, x.start)
          cache.set(x.key, { legs: r.legs, path: r.path })
        } catch (e) {
          cache.set(x.key, 'error')
          if (!off) setError(errText(e))
        }
        if (!off) tick((n) => n + 1)
      }
    }, 400)
    return () => {
      off = true
      clearTimeout(t)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, want])

  const days = inputs.map((x, i): DayPlan => {
    const c = cache.get(x.key)
    const base = trip!.base
    const need = x.pts.length - 1
    const ok = c && c !== 'error' && c.legs.length === need ? c : null
    const est = x.pts.slice(1).map((p, k) => {
      const min = estMin(x.pts[k], p, trip!.mode)
      return { min: Math.max(1, Math.round(min)), m: 0 }
    })
    const all = ok ? ok.legs.map((l) => ({ min: l.durationMin, m: l.distanceM })) : est
    const zero = { min: 0, m: 0 }
    const legs = x.places.map((_, k) => (base ? all[k] : k ? all[k - 1] : zero) ?? zero)
    const back = base && x.places.length ? (all[all.length - 1] ?? null) : null
    const rows = schedule(x.places, legs.map((l) => l.min), dayDate(trip!, i, trip!.from))
    const sum = [...legs, ...(back ? [back] : [])]
    return {
      places: x.places, legs, back, rows, exact: !!ok, busy: x.pts.length > 1 && !c,
      path: ok?.path.length ? ok.path : x.pts.map((p) => ({ lat: p.lat, lng: p.lng })),
      end: rows.length ? new Date(rows[rows.length - 1].dep.getTime() + (back?.min ?? 0) * 60000) : null,
      travel: sum.reduce((a, l) => a + l.min, 0), meters: sum.reduce((a, l) => a + l.m, 0),
    }
  })
  return { days, error }
}

export type Weather = { text: string; hi: number; lo: number; rain: number | null }
const WX: [number, string][] = [[0, 'Sonnig'], [2, 'Leicht bewölkt'], [3, 'Bewölkt'], [48, 'Nebel'], [57, 'Nieselregen'], [67, 'Regen'], [77, 'Schnee'], [82, 'Regenschauer'], [86, 'Schneeschauer'], [99, 'Gewitter']]
export function useWeather(trip: Trip | null): Record<string, Weather> {
  const [w, setW] = useState<Record<string, Weather>>({})
  const lat = trip?.center.lat.toFixed(2)
  const lng = trip?.center.lng.toFixed(2)
  const start = trip?.start
  const n = trip?.days.length ?? 0
  useEffect(() => {
    setW({})
    if (!trip || !n) return
    // Vorhersage reicht 16 Tage voraus
    const last = dayDate(trip, n - 1).getTime()
    if (last < Date.now() - 864e5 || dayDate(trip, 0).getTime() > Date.now() + 15 * 864e5) return
    const ac = new AbortController()
    fetch(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lng}&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=auto&forecast_days=16`, { signal: ac.signal })
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((j) => {
        const out: Record<string, Weather> = {}
        j.daily.time.forEach((t: string, i: number) => {
          const hi = j.daily.temperature_2m_max[i]
          if (typeof hi !== 'number') return
          out[t] = { text: (WX.find(([c]) => j.daily.weather_code[i] <= c) ?? WX[9])[1], hi: Math.round(hi), lo: Math.round(j.daily.temperature_2m_min[i]), rain: j.daily.precipitation_probability_max[i] ?? null }
        })
        setW(out)
      })
      .catch(() => {}) // Wetter ist Beiwerk: ohne Antwort einfach weglassen
    return () => ac.abort()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lat, lng, start, n])
  return w
}
export const weatherKey = (t: Trip, i: number) => iso(dayDate(t, i))

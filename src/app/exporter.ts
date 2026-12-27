import type { Trip } from './store.ts'
import { dayDate } from './store.ts'
import type { DayPlan } from './hooks.ts'
import type { Mode } from '../atlas/geo.ts'
import { fmtTime } from '../atlas/data.ts'

const GM = { WALKING: 'walking', BICYCLING: 'bicycling', TRANSIT: 'transit', DRIVING: 'driving' } as const
type P = { id: string; name: string }

export function mapsLink(stops: P[], mode: Mode, base?: P): string | null {
  const l = base ? [base, ...stops, base] : stops
  if (!stops.length) return null
  const e = encodeURIComponent
  if (l.length === 1) return `https://www.google.com/maps/search/?api=1&query=${e(l[0].name)}&query_place_id=${e(l[0].id)}`
  const a = l[0]
  const z = l[l.length - 1]
  const mid = l.slice(1, -1).slice(0, 9)
  let u = `https://www.google.com/maps/dir/?api=1&travelmode=${GM[mode]}&origin=${e(a.name)}&origin_place_id=${e(a.id)}&destination=${e(z.name)}&destination_place_id=${e(z.id)}`
  if (mid.length) u += `&waypoints=${e(mid.map((s) => s.name).join('|'))}&waypoint_place_ids=${e(mid.map((s) => s.id).join('|'))}`
  return u
}

export const fmtDay = (d: Date, long = false) => d.toLocaleDateString('de-DE', long ? { weekday: 'long', day: 'numeric', month: 'long' } : { weekday: 'short', day: 'numeric', month: 'numeric' })

export function asText(t: Trip, days: DayPlan[]): string {
  const out = [`${t.name}${t.city && !t.name.includes(t.city) ? ' · ' + t.city : ''}`]
  days.forEach((d, i) => {
    out.push('', `Tag ${i + 1} · ${fmtDay(dayDate(t, i), true)}`)
    d.places.forEach((p, k) => out.push(`${fmtTime(d.rows[k].begin)} ${p.name}${p.address ? ' (' + p.address + ')' : ''}`))
    if (!d.places.length) out.push('Noch frei')
    const m = mapsLink(d.places, t.mode, t.base)
    if (m) out.push(m)
  })
  return out.join('\n')
}

// Kalenderdatei mit Ortszeit (ohne Zeitzone), damit die Uhrzeiten am Reiseziel stimmen
export function asIcs(t: Trip, days: DayPlan[], stamp = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0')
  const f = (d: Date) => `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}T${p(d.getHours())}${p(d.getMinutes())}00`
  const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/([;,])/g, '\\$1')
  const fold = (l: string) => {
    const out: string[] = []
    let cur = ''
    let n = 0
    for (const ch of l) {
      const b = new TextEncoder().encode(ch).length
      if (n + b > 73) {
        out.push(cur)
        cur = ' '
        n = 1
      }
      cur += ch
      n += b
    }
    return [...out, cur].join('\r\n')
  }
  const L = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//ATLAS//Reiseplaner//DE']
  days.forEach((d, i) =>
    d.places.forEach((x, k) =>
      L.push('BEGIN:VEVENT', `UID:${t.id}-${i}-${k}@atlas`, `DTSTAMP:${stamp.toISOString().replace(/[-:]|\.\d+/g, '')}`, `DTSTART:${f(d.rows[k].begin)}`, `DTEND:${f(d.rows[k].dep)}`, `SUMMARY:${esc(x.name)}`, ...(x.address ? [`LOCATION:${esc(x.address)}`] : []), ...(x.note ? [`DESCRIPTION:${esc(x.note)}`] : []), 'END:VEVENT'),
    ),
  )
  L.push('END:VCALENDAR')
  return L.map(fold).join('\r\n') + '\r\n'
}

export async function saveFile(name: string, type: string, text: string): Promise<void> {
  const file = new File([text], name, { type })
  // Auf dem iPhone kann eine installierte Web-App Dateien nur über „Teilen" weitergeben
  const touch = matchMedia('(pointer: coarse)').matches
  if (touch && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] })
      return
    } catch (e) {
      if ((e as Error).name === 'AbortError') return
    }
  }
  const a = document.createElement('a')
  a.href = URL.createObjectURL(file)
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 10000)
}

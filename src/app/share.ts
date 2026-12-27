// Reise als Link: alles steckt im Teil hinter dem #, nichts landet auf einem Server.
// Empfangene Links sind fremde Daten und werden hier vollständig geprüft.
import type { Mode } from '../atlas/geo.ts'

export type SharedStop = { id: string; name: string; lat: number; lng: number; stay: number }
export type SharedTrip = {
  name: string
  city: string
  center: { lat: number; lng: number }
  start: string
  from: string
  to: string
  mode: Mode
  days: SharedStop[][]
}

const MODES: Mode[] = ['WALKING', 'BICYCLING', 'TRANSIT', 'DRIVING']
const MAX_LINK = 24000
const MAX_JSON = 200000

const toB64 = (b: Uint8Array) => {
  let s = ''
  for (const x of b) s += String.fromCharCode(x)
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}
const fromB64 = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))

async function readAll(st: ReadableStream<Uint8Array>, max: number): Promise<Uint8Array> {
  const r = st.getReader()
  const parts: Uint8Array[] = []
  let n = 0
  for (;;) {
    const { done, value } = await r.read()
    if (done) break
    n += value.length
    if (n > max) {
      await r.cancel()
      throw new Error('Der Link ist zu groß.')
    }
    parts.push(value)
  }
  const out = new Uint8Array(n)
  let o = 0
  for (const p of parts) {
    out.set(p, o)
    o += p.length
  }
  return out
}

export async function encodeTrip(t: SharedTrip): Promise<string> {
  const r5 = (n: number) => Math.round(n * 1e5) / 1e5
  const j = JSON.stringify([
    1, t.name, t.city, r5(t.center.lat), r5(t.center.lng), t.start, t.from, t.to, MODES.indexOf(t.mode),
    t.days.map((d) => d.map((s) => [s.id, s.name, r5(s.lat), r5(s.lng), s.stay])),
  ])
  const bytes = new TextEncoder().encode(j)
  if (typeof CompressionStream === 'undefined') return '0' + toB64(bytes)
  const st = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate-raw'))
  return '1' + toB64(await readAll(st as ReadableStream<Uint8Array>, MAX_JSON))
}

const str = (v: unknown, max: number, fb = '') => (typeof v === 'string' ? v.slice(0, max) : fb)
const num = (v: unknown, lo: number, hi: number) => {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < lo || v > hi) throw new Error('Der Link ist beschädigt.')
  return v
}
const time = (v: unknown, fb: string) => (typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v) ? v : fb)

export async function decodeTrip(code: string): Promise<SharedTrip> {
  if (code.length > MAX_LINK || !/^[01][\w-]+$/.test(code)) throw new Error('Der Link ist beschädigt.')
  let bytes: Uint8Array
  let a: any
  try {
    bytes = fromB64(code.slice(1))
    if (code[0] === '1')
      bytes = await readAll(
        new Blob([bytes as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate-raw')) as ReadableStream<Uint8Array>,
        MAX_JSON,
      )
    a = JSON.parse(new TextDecoder().decode(bytes))
  } catch {
    throw new Error('Der Link ist beschädigt oder unvollständig kopiert.')
  }
  if (!Array.isArray(a) || a[0] !== 1 || !Array.isArray(a[9])) throw new Error('Der Link ist beschädigt.')
  const start = str(a[5], 10)
  const seen = new Set<string>()
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start) || Number.isNaN(Date.parse(start))) throw new Error('Der Link ist beschädigt.')
  return {
    name: str(a[1], 80, 'Reise') || 'Reise',
    city: str(a[2], 80),
    center: { lat: num(a[3], -90, 90), lng: num(a[4], -180, 180) },
    start,
    from: time(a[6], '10:00'),
    to: time(a[7], '20:00'),
    mode: (Number.isInteger(a[8]) && MODES[a[8]]) || 'WALKING',
    days: a[9].slice(0, 14).map((d: unknown) => {
      if (!Array.isArray(d)) throw new Error('Der Link ist beschädigt.')
      return d.slice(0, 30).flatMap((s: any) => {
        const id = str(s?.[0], 300)
        if (!/^[\w-]{5,300}$/.test(id) || id in {}) throw new Error('Der Link ist beschädigt.')
        if (seen.has(id)) return []
        seen.add(id)
        return [{ id, name: str(s[1], 120, 'Ort') || 'Ort', lat: num(s[2], -90, 90), lng: num(s[3], -180, 180), stay: Math.round(num(s[4], 0, 720)) }]
      })
    }),
  }
}

// Aus eingefügtem Text (Bildunterschrift, Liste, geteilter Link) mögliche Ortsnamen ziehen.
export type Parsed = { names: string[]; src?: string; srcKind?: SrcKind; shortMaps: boolean }
export type SrcKind = 'instagram' | 'tiktok' | 'youtube' | 'maps' | 'web'

const URL_RE = /https?:\/\/[^\s<>"']+/gi
const MAX = 15

export function safeUrl(u: unknown): string | undefined {
  if (typeof u !== 'string' || u.length > 600) return undefined
  try {
    const x = new URL(u)
    return x.protocol === 'https:' || x.protocol === 'http:' ? x.href : undefined
  } catch {
    return undefined
  }
}

export function srcKind(u: string): SrcKind {
  let h = ''
  let p = ''
  try {
    const x = new URL(u)
    h = x.hostname.replace(/^www\./, '')
    p = x.pathname
  } catch {
    return 'web'
  }
  const is = (d: string) => h === d || h.endsWith('.' + d)
  if (is('instagram.com')) return 'instagram'
  if (is('tiktok.com')) return 'tiktok'
  if (is('youtube.com') || h === 'youtu.be') return 'youtube'
  if (h === 'maps.app.goo.gl' || h === 'goo.gl' || /^maps\.google\./.test(h) || (/(^|\.)google\.[a-z.]+$/.test(h) && p.startsWith('/maps'))) return 'maps'
  return 'web'
}

const dec = (s: string) => {
  try {
    return decodeURIComponent(s.replace(/\+/g, ' ')).trim()
  } catch {
    return s
  }
}

// Ortsnamen aus einem langen Google-Maps-Link
export function namesFromMaps(u: string): string[] {
  try {
    const x = new URL(u)
    const place = x.pathname.match(/\/maps\/(?:place|search)\/([^/@]+)/)
    if (place) return [dec(place[1])]
    const dir = x.pathname.match(/\/maps\/dir\/(.+)/)
    if (dir) return dir[1].split('/').filter((s) => s && !/^[@]|^data=|^am=/.test(s)).map(dec).filter((s) => !/^-?\d+\.\d+/.test(s))
    const q = x.searchParams.get('q') ?? x.searchParams.get('query')
    if (q && !/^-?\d+\.\d+/.test(q)) return [q.trim()]
  } catch {
    // kein lesbarer Link
  }
  return []
}

const LABEL = /^(tag|day)\s*\d+|^(frühstück|brunch|mittag(essen)?|abend(essen)?|kaffee|café|dinner|lunch|breakfast|hotel|essen|drinks?|bar|sehenswürdigkeit(en)?|restaurant|ort|location|adresse|museum|aussicht)$/i

function clean(line: string): string {
  let s = line
    .replace(/[\u200b-\u200f\u2060\ufeff]/g, '')
    .replace(/#[\p{L}\p{N}_]+/gu, ' ')
    .replace(/^\s*(?:[\d]\ufe0f?\u20e3|\d{1,2}\s*[.)]|[-•*–—▪►→✅✔]+)\s*/u, '')
    .replace(/[\p{Extended_Pictographic}\ufe0f\u20e3]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  if (/^@[\w.]+$/.test(s)) s = s.slice(1).replace(/[._]+/g, ' ')
  s = s.replace(/@[\w.]+/g, ' ')
  const colon = s.match(/^([^:]{2,40}):\s*(.*)$/)
  if (colon) s = LABEL.test(colon[1].trim()) ? colon[2] : colon[1]
  const dash = s.split(/\s[–—-]\s/)
  if (dash.length > 1) s = LABEL.test(dash[0].trim()) ? dash[1] : dash[0]
  return s.replace(/\s+/g, ' ').replace(/^[\s,.;:!"„“”-]+|[\s,;:!"„“”-]+$/g, '').trim()
}

export function parseInput(raw: string): Parsed {
  const text = raw.slice(0, 8000)
  const urls = (text.match(URL_RE) ?? []).map((u) => u.replace(/[).,;!?]+$/, ''))
  const names: string[] = []
  let shortMaps = false
  let src: string | undefined
  for (const u of urls) {
    const k = srcKind(u)
    if (k === 'maps') {
      const n = namesFromMaps(u)
      if (n.length) names.push(...n)
      else shortMaps = true
    }
    if (!src || (srcKind(src) === 'maps' && k !== 'maps')) src = safeUrl(u)
  }
  const mapsNamed = names.length > 0
  const body = text.replace(URL_RE, '\n')
  let parts: string[]
  if (body.includes('📍')) {
    // Vor dem ersten Pin steht fast immer Werbetext
    parts = body.split('📍').slice(1).map((s) => s.trim().split('\n')[0])
  } else {
    parts = body.split('\n').flatMap((l) => (/^\s*\d{1,2}[.)]\s/.test(l) ? l.split(/\s(?=\d{1,2}[.)]\s)/) : [l]))
  }
  const lines = parts.map(clean).filter((s) => s.length >= 3 && s.length <= 80 && /\p{L}{2}/u.test(s) && !LABEL.test(s))
  // Ganze Sätze sind keine Ortsnamen
  const good = lines.filter((s) => s.split(' ').length <= 9 && !/[!?]$/.test(s))
  // Google Maps teilt „Name\nAdresse\nLink": dann ist nur die erste Zeile der Ort
  if (shortMaps && !mapsNamed && good.length) names.push(good.slice(0, 2).join(', '))
  else if (!mapsNamed) names.push(...good)
  const seen = new Set<string>()
  const uniq = names.filter((n) => {
    const k = n.toLowerCase()
    return seen.has(k) ? false : (seen.add(k), true)
  })
  return { names: uniq.slice(0, MAX), src, srcKind: src ? srcKind(src) : undefined, shortMaps }
}

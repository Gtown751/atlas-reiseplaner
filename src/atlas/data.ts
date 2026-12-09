import type { Mode, Spot } from './geo'

export type Group = 'allein' | 'paar' | 'familie' | 'freunde'

export const GROUPS: { id: Group; label: string }[] = [
  { id: 'allein', label: 'Allein' },
  { id: 'paar', label: 'Zu zweit' },
  { id: 'familie', label: 'Familie mit Kindern' },
  { id: 'freunde', label: 'Freunde' },
]

export type CatId = 'erleben' | 'sehen' | 'essen' | 'cafe' | 'bar' | 'shopping' | 'natur'

export const CATS: { id: CatId; label: string; query: (g: Group, persons: number) => string }[] = [
  { id: 'erleben', label: 'Unternehmungen', query: () => '' },
  { id: 'sehen', label: 'Sehenswert', query: () => 'Sehenswürdigkeiten' },
  {
    id: 'essen',
    label: 'Essen',
    query: (g, p) =>
      g === 'familie'
        ? 'familienfreundliche Restaurants'
        : p >= 6
          ? 'Restaurants für große Gruppen'
          : g === 'paar'
            ? 'gemütliche Restaurants'
            : 'Restaurants',
  },
  { id: 'cafe', label: 'Cafés', query: (g) => (g === 'familie' ? 'Cafés und Eisdielen' : 'Cafés') },
  { id: 'bar', label: 'Bars', query: (_g, p) => (p >= 6 ? 'Bars und Kneipen für Gruppen' : 'Bars und Kneipen') },
  { id: 'shopping', label: 'Shopping', query: () => 'Einkaufen Geschäfte Innenstadt' },
  { id: 'natur', label: 'Natur', query: (g) => (g === 'familie' ? 'Parks und Spielplätze' : 'Parks und Natur') },
]

const IDEAS: Record<Group, string[]> = {
  allein: ['Museum', 'Aussichtspunkt', 'Stadtführung', 'Therme', 'Kino', 'Flohmarkt', 'Buchhandlung'],
  paar: ['Aussichtspunkt', 'Weinbar', 'Bootsverleih', 'Therme', 'Minigolf', 'Kino', 'Kochkurs'],
  familie: ['Zoo', 'Tierpark', 'Indoorspielplatz', 'Freizeitpark', 'Schwimmbad', 'Minigolf', 'Kindermuseum'],
  freunde: ['Escape Room', 'Bowling', 'Lasertag', 'Kletterhalle', 'Kartbahn', 'Billard', 'Biergarten'],
}

export function ideasFor(g: Group, persons: number): string[] {
  const list = [...IDEAS[g]]
  if (persons >= 6) list.unshift('Gruppenführung', 'Bowling', 'Escape Room')
  return [...new Set(list)].slice(0, 9)
}

export function groupHint(g: Group, persons: number): string | null {
  if (persons >= 8) return `Für ${persons} Personen lohnt es sich, Restaurants und Aktivitäten vorher zu reservieren.`
  if (persons >= 5) return `Ab ${persons} Personen besser vorher anrufen oder reservieren.`
  if (g === 'familie') return 'Achte bei Aktivitäten auf Kinderpreise und Altersgrenzen.'
  return null
}

export const MODES: { id: Mode; label: string; verb: string }[] = [
  { id: 'WALKING', label: 'Zu Fuß', verb: 'zu Fuß' },
  { id: 'BICYCLING', label: 'Rad', verb: 'mit dem Rad' },
  { id: 'TRANSIT', label: 'ÖPNV', verb: 'mit Bus & Bahn' },
  { id: 'DRIVING', label: 'Auto', verb: 'mit dem Auto' },
]

export const DETOUR_TYPES = [
  'cafe',
  'bakery',
  'ice_cream_shop',
  'tourist_attraction',
  'park',
  'historical_landmark',
  'art_gallery',
]

export function defaultStay(type?: string): number {
  const t = (type ?? '').toLowerCase()
  if (/restaurant|imbiss|pizzeria|steak|grill|küche|bistro/.test(t)) return 75
  if (/café|cafe|bäckerei|eis|konditorei/.test(t)) return 45
  if (/museum|galerie|zoo|park|freizeit|therme|bad/.test(t)) return 90
  if (/bar|kneipe|pub/.test(t)) return 60
  if (/geschäft|laden|markt|shop|boutique|kaufhaus/.test(t)) return 40
  return 60
}

export function fmtTime(d: Date): string {
  return d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })
}

export function fmtDur(min: number): string {
  if (min < 60) return `${min} Min`
  const h = Math.floor(min / 60)
  const m = min % 60
  return m ? `${h} Std ${m} Min` : `${h} Std`
}

export function fmtDist(m: number): string {
  if (m < 1000) return `${Math.round(m / 10) * 10} m`
  return `${(m / 1000).toLocaleString('de-DE', { maximumFractionDigits: 1 })} km`
}

const LEVELS: Record<string, string> = {
  FREE: 'Kostenlos',
  INEXPENSIVE: '€',
  MODERATE: '€€',
  EXPENSIVE: '€€€',
  VERY_EXPENSIVE: '€€€€',
}

export function priceLabel(s: Spot): string | null {
  return s.priceLevel ? (LEVELS[s.priceLevel] ?? null) : null
}

export function costLine(s: Spot, persons: number): string | null {
  if (s.priceFrom == null) return null
  const cur = !s.currency || s.currency === 'EUR' ? '€' : s.currency
  const per = s.priceTo != null ? `${s.priceFrom}–${s.priceTo} ${cur}` : `ab ${s.priceFrom} ${cur}`
  if (persons <= 1) return `ca. ${per} pro Person`
  const tot =
    s.priceTo != null
      ? `${s.priceFrom * persons}–${s.priceTo * persons} ${cur}`
      : `ab ${s.priceFrom * persons} ${cur}`
  return `ca. ${per} p. P. · für ${persons}: ${tot}`
}

export function todayStr(): string {
  const d = new Date()
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

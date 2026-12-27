// Tagesplan: Zeitplan mit Öffnungszeiten und automatische Verteilung auf mehrere Tage.
// Reine Rechenlogik ohne Google und ohne Oberfläche, damit sie sich testen lässt.
import { distM, isOpenAt } from '../atlas/geo.ts'
import type { Cat, LatLng, Mode, Spot } from '../atlas/geo.ts'

export type PlanStop = { id: string; lat: number; lng: number; cat?: Cat; periods?: Spot['periods']; stay: number }
export type Row = { arr: Date; begin: Date; dep: Date; wait: number; status: 'offen' | 'zu' | 'schliesst' | 'unbekannt' }

const MIN = 60000
const MAX_WAIT = 90

// Geschätzte Wegzeit in Minuten. Google rechnet später genau, zum Verteilen reicht die Schätzung.
export function estMin(a: LatLng, b: LatLng, mode: Mode): number {
  const m = distM(a, b) * 1.3
  const walk = m / 75
  if (mode === 'WALKING') return walk
  if (mode === 'BICYCLING') return Math.min(walk, 2 + m / 230)
  if (mode === 'TRANSIT') return Math.min(walk, 9 + m / 330)
  return Math.min(walk, 5 + m / 550)
}

// Wartezeit bis zur Öffnung, höchstens MAX_WAIT Minuten. null = öffnet in der Zeit nicht.
function waitFor(periods: Spot['periods'], at: Date): number | null {
  if (isOpenAt(periods, at) !== false) return 0
  for (let w = 5; w <= MAX_WAIT; w += 5) {
    if (!isOpenAt(periods, new Date(at.getTime() + w * MIN))) continue
    // auf die Minute genau
    while (w > 1 && isOpenAt(periods, new Date(at.getTime() + (w - 1) * MIN))) w--
    return w
  }
  return null
}

// legs[i] = Weg ZU Stopp i in Minuten (legs[0] = Weg von der Unterkunft, sonst 0)
export function schedule(stops: Pick<PlanStop, 'periods' | 'stay'>[], legs: number[], start: Date): Row[] {
  const rows: Row[] = []
  let t = start.getTime()
  stops.forEach((s, i) => {
    t += Math.round(legs[i] ?? 0) * MIN
    const arr = new Date(t)
    const w = waitFor(s.periods, arr)
    const begin = new Date(t + (w ?? 0) * MIN)
    const dep = new Date(begin.getTime() + s.stay * MIN)
    let status: Row['status'] = 'offen'
    if (!s.periods?.length) status = 'unbekannt'
    else if (w === null) status = 'zu'
    else if (isOpenAt(s.periods, new Date(dep.getTime() - MIN)) === false) status = 'schliesst'
    rows.push({ arr, begin, dep, wait: w ?? 0, status })
    t = dep.getTime()
  })
  return rows
}

export type DayFrame = { start: Date; end: Date }

function dayCost(day: PlanStop[], f: DayFrame, mode: Mode, base: LatLng | null, avgStay: number): number {
  if (!day.length) return 0
  const legs = day.map((s, i) => (i ? estMin(day[i - 1], s, mode) : base ? estMin(base, s, mode) : 0))
  const back = base ? estMin(day[day.length - 1], base, mode) : 0
  const rows = schedule(day, legs, f.start)
  let c = (legs.reduce((a, b) => a + b, 0) + back) * 1.6
  let meals = 0
  rows.forEach((r, i) => {
    c += r.wait * 0.6
    if (r.status === 'zu') c += 400
    if (r.status === 'schliesst') c += 60
    const h = r.begin.getHours() + r.begin.getMinutes() / 60
    const cat = day[i].cat
    if (cat === 'essen') {
      meals++
      if (!((h >= 11.5 && h <= 14.5) || (h >= 17.5 && h <= 21))) c += 35
      if (i && day[i - 1].cat === 'essen') c += 60
    }
    if (cat === 'bar' && h < 17) c += 20 + (17 - h) * 20
  })
  if (meals > 2) c += (meals - 2) * 60
  const end = rows[rows.length - 1].dep.getTime() + back * MIN
  const over = (end - f.end.getTime()) / MIN
  if (over > 0) c += over * 8
  // Tage gleichmäßig füllen: Programm je Tag nah am Durchschnitt, kein Tag randvoll
  const load = (end - f.start.getTime()) / Math.max(1, f.end.getTime() - f.start.getTime())
  const share = day.reduce((a, x) => a + x.stay, 0) / avgStay
  return c + load * load * 60 + share * share * BAL
}

const DROP = 320
const BAL = 100

export type Solved = { days: PlanStop[][]; rest: PlanStop[]; total: number }

// Mehrere Anläufe mit verschiedenen Startreihenfolgen, der beste gewinnt.
// Ein einzelner Anlauf bleibt leicht bei einem Plan mit Umwegen hängen.
export function autoPlan(
  places: PlanStop[],
  frames: DayFrame[],
  mode: Mode,
  base: LatLng | null = null,
): { days: PlanStop[][]; rest: { stop: PlanStop; why: 'zu' | 'zeit' }[] } {
  if (!frames.length) return { days: [], rest: places.map((stop) => ({ stop, why: 'zeit' })) }
  const c0 = base ?? {
    lat: places.reduce((a, p) => a + p.lat, 0) / (places.length || 1),
    lng: places.reduce((a, p) => a + p.lng, 0) / (places.length || 1),
  }
  // Weit auseinander liegende Orte zuerst: sie bilden die Kerne der Tage
  const order = [...places].sort((a, b) => distM(c0, b) - distM(c0, a) || (a.id < b.id ? -1 : 1))
  let best = solve(order, frames, mode, base)
  let seed = 7
  const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648
  // Den besten Plan immer wieder teilweise auflösen und neu zusammensetzen
  const until = Date.now() + 900
  const tries = places.length < 3 ? 0 : 240
  for (let k = 0; k < tries && Date.now() < until; k++) {
    // Ab und zu ganz von vorn, sonst 25 bis 65 % der Orte neu verteilen
    const share = k % 8 === 7 ? 1 : 0.25 + rnd() * 0.4
    const out = new Set(order.filter(() => rnd() < share))
    const again = [...out]
    for (let i = again.length - 1; i > 0; i--) {
      const j = Math.floor(rnd() * (i + 1))
      ;[again[i], again[j]] = [again[j], again[i]]
    }
    const r = solve([...again, ...best.rest.filter((s) => !out.has(s))], frames, mode, base, best.days.map((d) => d.filter((s) => !out.has(s))))
    if (r.total < best.total - 0.01) best = r
  }
  return { days: best.days, rest: best.rest.map((stop) => ({ stop, why: opensAtAll(stop, frames) ? 'zeit' : 'zu' })) }
}

export function solve(
  left: PlanStop[],
  frames: DayFrame[],
  mode: Mode,
  base: LatLng | null,
  days: PlanStop[][] = frames.map(() => []),
): Solved {
  const rest: PlanStop[] = []
  const avgStay = Math.max(30, [...left, ...days.flat()].reduce((a, p) => a + p.stay, 0) / frames.length)
  const cost = (d: number, l: PlanStop[]) => dayCost(l, frames[d], mode, base, avgStay)
  const costs = days.map((l, d) => cost(d, l))

  const bestInsert = (s: PlanStop) => {
    let best = { d: -1, i: 0, c: DROP }
    for (let d = 0; d < days.length; d++)
      for (let i = 0; i <= days[d].length; i++) {
        const l = [...days[d].slice(0, i), s, ...days[d].slice(i)]
        const delta = cost(d, l) - costs[d]
        if (delta < best.c - 1e-6) best = { d, i, c: delta }
      }
    return best
  }
  const put = (s: PlanStop) => {
    const b = bestInsert(s)
    if (b.d < 0) return false
    days[b.d].splice(b.i, 0, s)
    costs[b.d] = cost(b.d, days[b.d])
    return true
  }

  for (const s of left) if (!put(s)) rest.push(s)

  // Verbessern: verschieben, tauschen, Teilstrecken umdrehen
  for (let round = 0; round < 40; round++) {
    let changed = false
    for (const s of [...days.flat()]) {
      const d = days.findIndex((l) => l.includes(s))
      const before = days[d]
      const beforeCost = costs[d]
      days[d] = before.filter((x) => x !== s)
      costs[d] = cost(d, days[d])
      const gain = beforeCost - costs[d]
      const b = bestInsert(s)
      if (b.d >= 0 && b.c < gain - 0.01) {
        put(s)
        changed = true
      } else if (gain > DROP + 0.01) {
        rest.push(s)
        changed = true
      } else {
        days[d] = before
        costs[d] = beforeCost
      }
    }
    for (let a = 0; a < days.length; a++)
      for (let b = a; b < days.length; b++)
        for (let i = 0; i < days[a].length; i++)
          for (let j = a === b ? i + 1 : 0; j < days[b].length; j++) {
            const la = [...days[a]]
            const lb = a === b ? la : [...days[b]]
            ;[la[i], lb[j]] = [lb[j], la[i]]
            const ca = cost(a, la)
            const cb = a === b ? 0 : cost(b, lb)
            const old = costs[a] + (a === b ? 0 : costs[b])
            if (ca + cb < old - 0.01) {
              days[a] = la
              costs[a] = ca
              if (a !== b) {
                days[b] = lb
                costs[b] = cb
              }
              changed = true
            }
          }
    for (let d = 0; d < days.length; d++)
      for (let i = 0; i < days[d].length - 1; i++)
        for (let j = i + 1; j < days[d].length; j++) {
          const l = [...days[d].slice(0, i), ...days[d].slice(i, j + 1).reverse(), ...days[d].slice(j + 1)]
          const c = cost(d, l)
          if (c < costs[d] - 0.01) {
            days[d] = l
            costs[d] = c
            changed = true
          }
        }
    for (const s of [...rest])
      if (put(s)) {
        rest.splice(rest.indexOf(s), 1)
        changed = true
      }
    if (!changed) break
  }

  return { days, rest, total: costs.reduce((a, b) => a + b, 0) + rest.length * DROP }
}

// Hat der Ort an irgendeinem Reisetag im Zeitfenster geöffnet?
function opensAtAll(s: PlanStop, frames: DayFrame[]): boolean {
  if (!s.periods?.length) return true
  return frames.some((f) => {
    for (let t = f.start.getTime(); t < f.end.getTime(); t += 15 * MIN) if (isOpenAt(s.periods, new Date(t))) return true
    return false
  })
}

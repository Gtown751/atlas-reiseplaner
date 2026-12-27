// Google Maps helpers for ATLAS: loading, Places (New) search, Routes, opening hours.
// Uses the Maps JavaScript API with the "places" and "routes" libraries.

export type Cat = 'essen' | 'cafe' | 'bar' | 'sehen' | 'natur' | 'shopping' | 'hotel' | 'sonst'
export type LatLng = { lat: number; lng: number }

export type Spot = {
  id: string
  name: string
  lat: number
  lng: number
  address?: string
  type?: string
  cat?: Cat
  tz?: number // Zeitverschiebung des Ortes zu UTC in Minuten
  rating?: number
  ratingCount?: number
  priceLevel?: string
  priceFrom?: number
  priceTo?: number
  currency?: string
  photo?: string
  mapsUrl?: string
  summary?: string
  hours?: string[]
  // Opening periods: o/c = [day (0 = Sunday), hour, minute]; c null = open around the clock
  periods?: { o: number[]; c: number[] | null }[]
}

export type Mode = 'WALKING' | 'BICYCLING' | 'TRANSIT' | 'DRIVING'
export type Leg = { durationMin: number; distanceM: number }
export type RouteResult = {
  legs: Leg[]
  path: LatLng[]
  order?: number[]
  routes: any[]
}

declare global {
  interface Window {
    google?: any
    __atlasMapsReady?: () => void
    gm_authFailure?: () => void
  }
}

let loading: Promise<any> | null = null
const authListeners = new Set<() => void>()
let authFailed = false

export function onAuthFailure(fn: () => void): () => void {
  if (authFailed) fn()
  authListeners.add(fn)
  return () => {
    authListeners.delete(fn)
  }
}

export function loadGoogleMaps(key: string): Promise<any> {
  if (typeof window === 'undefined') return Promise.reject(new Error('Kein Browser'))
  if (window.google?.maps?.importLibrary) return Promise.resolve(window.google)
  if (loading) return loading
  loading = new Promise((resolve, reject) => {
    window.__atlasMapsReady = () => resolve(window.google)
    window.gm_authFailure = () => {
      authFailed = true
      authListeners.forEach((f) => f())
    }
    const s = document.createElement('script')
    s.src =
      'https://maps.googleapis.com/maps/api/js?key=' +
      encodeURIComponent(key) +
      '&v=weekly&loading=async&language=de&region=DE&callback=__atlasMapsReady'
    s.async = true
    s.onerror = () => {
      loading = null
      reject(new Error('Google Maps konnte nicht geladen werden. Bist du online?'))
    }
    document.head.appendChild(s)
  })
  return loading
}

export function lib(name: string): Promise<any> {
  return window.google.maps.importLibrary(name)
}

export function toLatLng(p: any): LatLng {
  return {
    lat: typeof p.lat === 'function' ? p.lat() : p.lat,
    lng: typeof p.lng === 'function' ? p.lng() : p.lng,
  }
}

const PLACE_FIELDS = [
  'id',
  'displayName',
  'location',
  'formattedAddress',
  'rating',
  'userRatingCount',
  'priceLevel',
  'priceRange',
  'primaryType',
  'primaryTypeDisplayName',
  'utcOffsetMinutes',
  'regularOpeningHours',
  'photos',
  'googleMapsURI',
  'editorialSummary',
]

// Grobe Kategorie aus Googles Haupttyp (z. B. "italian_restaurant" -> essen)
export function catOf(t?: string | null): Cat {
  const x = t ?? ''
  if (/hotel|lodging|hostel|motel|campground|guest_house|bed_and_breakfast|resort|inn$/.test(x)) return 'hotel'
  if (/cafe|coffee|bakery|ice_cream|tea_house|dessert|confectionery|juice/.test(x)) return 'cafe'
  if (/(^|_)bar$|pub|night_club|brewery|winery|beer_garden|wine/.test(x)) return 'bar'
  if (/restaurant|food|meal_|deli|diner|bistro|steak|sandwich/.test(x)) return 'essen'
  if (/park$|garden|beach|hiking|lake|forest|nature|mountain|zoo|playground/.test(x) && !/amusement|water_park|parking/.test(x)) return 'natur'
  if (/store|shop|market|mall/.test(x)) return 'shopping'
  if (/museum|attraction|gallery|landmark|monument|church|castle|theater|tourist|historical|cultural|plaza|bridge|observation|amusement|aquarium|water_park|stadium|opera|library|palace|temple|mosque|synagogue/.test(x)) return 'sehen'
  return 'sonst'
}

function money(m: any): number | undefined {
  if (!m) return undefined
  const n = Number(m.units ?? 0) + (m.nanos ? m.nanos / 1e9 : 0)
  return Number.isFinite(n) ? Math.round(n) : undefined
}

function toSpot(p: any): Spot {
  const loc = toLatLng(p.location)
  let photo: string | undefined
  try {
    photo = p.photos?.[0]?.getURI({ maxWidth: 480 })
  } catch {
    photo = undefined
  }
  const pr = p.priceRange
  const periods = p.regularOpeningHours?.periods?.map((x: any) => ({
    o: [x.open.day, x.open.hour ?? 0, x.open.minute ?? 0],
    c: x.close ? [x.close.day, x.close.hour ?? 0, x.close.minute ?? 0] : null,
  }))
  return {
    id: p.id,
    name: p.displayName ?? 'Ohne Namen',
    lat: loc.lat,
    lng: loc.lng,
    address: p.formattedAddress ?? undefined,
    type: p.primaryTypeDisplayName ?? undefined,
    cat: catOf(p.primaryType),
    // Gleiche Zeit wie auf dem Handy: nichts merken, dann stimmt es auch nach der Zeitumstellung
    tz: p.utcOffsetMinutes == null || p.utcOffsetMinutes === -new Date().getTimezoneOffset() ? undefined : p.utcOffsetMinutes,
    rating: p.rating ?? undefined,
    ratingCount: p.userRatingCount ?? undefined,
    priceLevel: p.priceLevel ? String(p.priceLevel).toUpperCase().replace(/\s+/g, '_') : undefined,
    priceFrom: money(pr?.startPrice),
    priceTo: money(pr?.endPrice),
    currency: pr?.startPrice?.currencyCode ?? undefined,
    photo,
    mapsUrl: p.googleMapsURI ?? undefined,
    summary: p.editorialSummary ?? undefined,
    hours: p.regularOpeningHours?.weekdayDescriptions ?? undefined,
    periods: periods?.length ? periods : undefined,
  }
}

export async function findCity(name: string): Promise<{ name: string; center: LatLng } | null> {
  const { Place } = await lib('places')
  const { places } = await Place.searchByText({
    textQuery: name,
    fields: ['displayName', 'location'],
    maxResultCount: 1,
    language: 'de',
    region: 'de',
  })
  const p = places?.[0]
  if (!p?.location) return null
  return { name: p.displayName ?? name, center: toLatLng(p.location) }
}

export async function searchText(
  query: string,
  center: LatLng | null,
  opts: { openNow?: boolean; max?: number } = {},
): Promise<Spot[]> {
  const { Place } = await lib('places')
  const req: any = {
    textQuery: query,
    fields: PLACE_FIELDS,
    maxResultCount: opts.max ?? 12,
    language: 'de',
    region: 'de',
  }
  if (center) req.locationBias = { center, radius: 12000 }
  if (opts.openNow) req.isOpenNow = true
  const { places } = await Place.searchByText(req)
  return (places ?? []).map(toSpot)
}

export async function searchNearby(
  center: LatLng,
  radius: number,
  types: string[],
  max = 6,
): Promise<Spot[]> {
  const { Place } = await lib('places')
  const { places } = await Place.searchNearby({
    fields: PLACE_FIELDS,
    locationRestriction: { center, radius },
    includedTypes: types,
    maxResultCount: max,
    language: 'de',
    region: 'de',
  })
  return (places ?? []).map(toSpot)
}

// Einen Ort frisch von Google holen (Tippen auf die Karte, veraltete Daten)
export async function fetchSpot(id: string): Promise<Spot> {
  const { Place } = await lib('places')
  const p = new Place({ id, requestedLanguage: 'de' })
  await p.fetchFields({ fields: PLACE_FIELDS.filter((f) => f !== 'id') })
  return toSpot(p)
}

export type Extra = { groups?: boolean; children?: boolean; reservable?: boolean }

export async function fetchExtra(id: string): Promise<Extra> {
  const { Place } = await lib('places')
  const p = new Place({ id })
  await p.fetchFields({ fields: ['isGoodForGroups', 'isGoodForChildren', 'isReservable'] })
  return {
    groups: p.isGoodForGroups ?? undefined,
    children: p.isGoodForChildren ?? undefined,
    reservable: p.isReservable ?? undefined,
  }
}

function legOf(l: any): Leg {
  return {
    durationMin: Math.max(1, Math.round((l?.durationMillis ?? 0) / 60000)),
    distanceM: l?.distanceMeters ?? 0,
  }
}

export async function computeRoute(
  stops: { lat: number; lng: number; stay: number }[],
  mode: Mode,
  depart: Date,
  optimize = false,
): Promise<RouteResult> {
  const { Route } = await lib('routes')
  const pt = (s: { lat: number; lng: number }) => ({ lat: s.lat, lng: s.lng })
  if (mode !== 'TRANSIT') {
    const fields = ['path', 'legs', 'durationMillis', 'distanceMeters']
    const req: any = {
      origin: pt(stops[0]),
      destination: pt(stops[stops.length - 1]),
      intermediates: stops.slice(1, -1).map((s) => ({ location: pt(s) })),
      travelMode: mode,
      language: 'de',
      region: 'de',
      fields,
    }
    if (optimize && stops.length > 3) {
      req.optimizeWaypointOrder = true
      fields.push('optimizedIntermediateWaypointIndices')
    }
    const { routes } = await Route.computeRoutes(req)
    const r = routes?.[0]
    if (!r) throw new Error('Google hat keine Route gefunden.')
    return {
      legs: (r.legs ?? []).map(legOf),
      path: (r.path ?? []).map(toLatLng),
      order: r.optimizedIntermediateWaypointIndices ?? undefined,
      routes: [r],
    }
  }
  // Public transport: Google computes transit only between two points, so leg by leg.
  const legs: Leg[] = []
  const path: LatLng[] = []
  const all: any[] = []
  const now = Date.now()
  let t = Math.max(depart.getTime(), now)
  for (let i = 0; i < stops.length - 1; i++) {
    t += stops[i].stay * 60000
    const { routes } = await Route.computeRoutes({
      origin: pt(stops[i]),
      destination: pt(stops[i + 1]),
      travelMode: 'TRANSIT',
      departureTime: new Date(Math.max(t, now)),
      language: 'de',
      region: 'de',
      fields: ['path', 'legs', 'durationMillis', 'distanceMeters'],
    })
    const r = routes?.[0]
    if (!r) throw new Error('Keine Verbindung mit Bus und Bahn gefunden.')
    const leg = legOf(r)
    legs.push(leg)
    t += leg.durationMin * 60000
    path.push(...(r.path ?? []).map(toLatLng))
    all.push(r)
  }
  return { legs, path, routes: all }
}

export function distM(a: LatLng, b: LatLng): number {
  const R = 6371000
  const rad = Math.PI / 180
  const dLat = (b.lat - a.lat) * rad
  const dLng = (b.lng - a.lng) * rad
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2
  return 2 * R * Math.asin(Math.sqrt(h))
}

const WEEK = 7 * 1440

// true = open, false = closed, undefined = no opening hours known
export function isOpenAt(periods: Spot['periods'], date: Date): boolean | undefined {
  if (!periods?.length) return undefined
  const t = date.getDay() * 1440 + date.getHours() * 60 + date.getMinutes()
  for (const p of periods) {
    if (!p.c) return true
    const start = p.o[0] * 1440 + p.o[1] * 60 + p.o[2]
    let end = p.c[0] * 1440 + p.c[1] * 60 + p.c[2]
    if (end <= start) end += WEEK
    if ((t >= start && t < end) || (t + WEEK >= start && t + WEEK < end)) return true
  }
  return false
}

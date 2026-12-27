import test from 'node:test'
import assert from 'node:assert/strict'
import { autoPlan, estMin, schedule } from '../src/app/plan.ts'
import type { PlanStop } from '../src/app/plan.ts'
import { namesFromMaps, parseInput, safeUrl, srcKind } from '../src/app/parse.ts'
import { decodeTrip, encodeTrip } from '../src/app/share.ts'
import { catOf } from '../src/atlas/geo.ts'
import * as store from '../src/app/store.ts'
import { mapsLink } from '../src/app/exporter.ts'

// Öffnungszeiten: d = Wochentage (0 = Sonntag), von/bis Stunde
const open = (d: number[], a: number, b: number) => d.map((x) => ({ o: [x, a, 0], c: b < 24 ? [x, b, 0] : [(x + 1) % 7, b - 24, 0] }))
const all = [0, 1, 2, 3, 4, 5, 6]
const P = (id: string, lat: number, lng: number, o: Partial<PlanStop> = {}): PlanStop => ({ id, lat, lng, stay: 60, cat: 'sehen', ...o })
// Montag, 4. Januar 2027
const frames = (n: number, from = 10, to = 20) =>
  Array.from({ length: n }, (_, i) => ({ start: new Date(2027, 0, 4 + i, from), end: new Date(2027, 0, 4 + i, to) }))
const ids = (d: PlanStop[]) => d.map((s) => s.id)

test('Zeitplan wartet kurz auf Öffnung und erkennt geschlossen', () => {
  const s = [
    { stay: 60, periods: open(all, 10, 18) },
    { stay: 60, periods: open(all, 9, 10) },
    { stay: 60, periods: open(all, 9, 12) },
  ]
  const r = schedule(s, [0, 15, 0], new Date(2027, 0, 4, 9, 30))
  assert.equal(r[0].wait, 30)
  assert.equal(r[0].dep.getHours(), 11)
  assert.equal(r[1].status, 'zu')
  assert.equal(schedule([{ stay: 60, periods: open(all, 12, 18) }], [0], new Date(2027, 0, 4, 11, 24))[0].begin.getMinutes(), 0)
  assert.equal(r[2].status, 'zu')
  const c = schedule([{ stay: 120, periods: open(all, 9, 12) }], [0], new Date(2027, 0, 4, 11))
  assert.equal(c[0].status, 'schliesst')
  assert.equal(schedule([{ stay: 60, periods: open(all, 9, 12) }], [0], new Date(2027, 0, 4, 11))[0].status, 'offen')
})

test('zwei Stadtteile landen an zwei Tagen, kein Zickzack', () => {
  const west = [0, 1, 2, 3].map((i) => P('w' + i, 48.85 + i * 0.002, 2.28))
  const east = [0, 1, 2, 3].map((i) => P('o' + i, 48.85 + i * 0.002, 2.4))
  const mix = [west[2], east[0], west[0], east[3], east[1], west[3], west[1], east[2]]
  const r = autoPlan(mix, frames(2), 'WALKING')
  assert.equal(r.rest.length, 0)
  for (const d of r.days) {
    assert.equal(d.length, 4)
    assert.equal(new Set(d.map((s) => s.id[0])).size, 1, 'Tag mischt Stadtteile: ' + ids(d))
    const n = d.map((s) => +s.id[1])
    assert.ok(String(n) === '0,1,2,3' || String(n) === '3,2,1,0', 'Reihenfolge: ' + n)
  }
})

test('Museum mit Ruhetag Montag kommt auf Dienstag', () => {
  const m = P('museum', 48.86, 2.33, { periods: open([0, 2, 3, 4, 5, 6], 10, 18) })
  const others = [0, 1, 2].map((i) => P('x' + i, 48.86 + i * 0.001, 2.331, { stay: 90 }))
  const r = autoPlan([m, ...others], frames(2), 'WALKING')
  assert.ok(ids(r.days[1]).includes('museum'), JSON.stringify(r.days.map(ids)))
})

test('Ort, der an keinem Reisetag öffnet, wird mit Grund aussortiert', () => {
  const r = autoPlan([P('a', 48.86, 2.33), P('sonntag', 48.861, 2.33, { periods: open([0], 9, 18) })], frames(2), 'WALKING')
  assert.deepEqual(r.rest.map((x) => [x.stop.id, x.why]), [['sonntag', 'zu']])
})

test('zu viele Orte: Rest statt überlanger Tag, nichts geht verloren', () => {
  const many = Array.from({ length: 14 }, (_, i) => P('p' + i, 48.86 + (i % 4) * 0.003, 2.33 + Math.floor(i / 4) * 0.003, { stay: 90 }))
  const f = frames(1)
  const r = autoPlan(many, f, 'WALKING')
  assert.equal(r.days.flat().length + r.rest.length, 14)
  assert.equal(new Set([...ids(r.days[0]), ...r.rest.map((x) => x.stop.id)]).size, 14)
  assert.ok(r.rest.length > 0 && r.rest.every((x) => x.why === 'zeit'))
  const d = r.days[0]
  const rows = schedule(d, d.map((s, i) => (i ? estMin(d[i - 1], s, 'WALKING') : 0)), f[0].start)
  assert.ok(rows.at(-1)!.dep.getTime() <= f[0].end.getTime() + 45 * 60000)
})

test('Restaurant liegt zur Essenszeit, Bar am Abend', () => {
  const l = [P('r', 48.86, 2.33, { cat: 'essen' }), P('b', 48.861, 2.33, { cat: 'bar' }), ...[0, 1, 2, 3, 4].map((i) => P('s' + i, 48.86 + i * 0.001, 2.331))]
  const f = frames(1, 10, 21)
  const d = autoPlan(l, f, 'WALKING').days[0]
  const rows = schedule(d, d.map((s, i) => (i ? estMin(d[i - 1], s, 'WALKING') : 0)), f[0].start)
  const at = (id: string) => rows[d.findIndex((s) => s.id === id)].begin
  const h = at('r').getHours() + at('r').getMinutes() / 60
  assert.ok((h >= 11.5 && h <= 14.5) || h >= 17.5, 'Restaurant um ' + h)
  assert.ok(at('b').getHours() >= 16, 'Bar um ' + at('b').getHours())
})

test('60 Orte auf 7 Tage sind schnell genug', () => {
  const l = Array.from({ length: 60 }, (_, i) => P('q' + i, 48.8 + ((i * 37) % 60) / 600, 2.25 + ((i * 53) % 60) / 500, { periods: open(all, 9, 19) }))
  const t = Date.now()
  const r = autoPlan(l, frames(7), 'TRANSIT', { lat: 48.86, lng: 2.33 })
  assert.equal(r.days.flat().length + r.rest.length, 60)
  assert.ok(Date.now() - t < 4000, Date.now() - t + ' ms')
})

test('Text aus einer Bildunterschrift', () => {
  const p = parseInput('Paris Hidden Gems 😍 speichern!\n📍 Café de Flore – bester Kakao\n📍Sainte-Chapelle\n📍 @le.petit.bistro\n#paris #travel https://www.instagram.com/reel/abc123/')
  assert.deepEqual(p.names, ['Café de Flore', 'Sainte-Chapelle', 'le petit bistro'])
  assert.equal(p.srcKind, 'instagram')
})

test('Nummerierte Liste, Tageszeiten und Sätze', () => {
  assert.deepEqual(parseInput('1. Eiffelturm 2. Louvre 3) Panthéon').names, ['Eiffelturm', 'Louvre', 'Panthéon'])
  assert.deepEqual(parseInput('Frühstück: Holybelly\nLouvre: unbedingt vorher buchen\nTag 1\nDas war wirklich der schönste Urlaub den wir jemals zusammen gemacht haben').names, ['Holybelly', 'Louvre'])
  assert.deepEqual(parseInput('Café Central, Herrengasse 14, 1010 Wien').names, ['Café Central, Herrengasse 14, 1010 Wien'])
  assert.deepEqual(parseInput('https://vm.tiktok.com/ZMabc/').names, [])
})

test('Google-Maps-Links', () => {
  assert.deepEqual(namesFromMaps('https://www.google.com/maps/place/Sparrenburg+Bielefeld/@52.01,8.54,17z/data=!3m1'), ['Sparrenburg Bielefeld'])
  assert.deepEqual(namesFromMaps('https://www.google.de/maps/dir/Bielefeld/Paderborn/@51.8,8.6,10z'), ['Bielefeld', 'Paderborn'])
  const p = parseInput('Sparrenburg\nAm Sparrenberg 40, 33602 Bielefeld\nhttps://maps.app.goo.gl/xyz')
  assert.deepEqual(p.names, ['Sparrenburg, Am Sparrenberg 40, 33602 Bielefeld'])
  assert.equal(srcKind('https://evil-instagram.com/x'), 'web')
  assert.equal(safeUrl('javascript:alert(1)'), undefined)
})

test('Reise-Link hin und zurück, kaputte Links werden abgelehnt', async () => {
  const t = {
    name: 'Paris „zu zweit“', city: 'Paris', center: { lat: 48.85, lng: 2.35 }, start: '2027-04-01', from: '09:30', to: '21:00', mode: 'TRANSIT' as const,
    days: [[{ id: 'ChIJabc_-123', name: 'Café', lat: 48.85, lng: 2.35, stay: 45 }], []],
  }
  const c = await encodeTrip(t)
  assert.deepEqual(await decodeTrip(c), t)
  for (const bad of ['', '1', '1abc', c.slice(0, -9), '0' + btoa('[1]'), '9' + c]) await assert.rejects(decodeTrip(bad), bad)
  const evil = (over: any[]) => '0' + btoa(JSON.stringify([1, 'x', 'y', 1, 1, '2027-04-01', '09:00', '20:00', 0, [[over]]])).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_')
  await assert.rejects(decodeTrip(evil(['<img src=x>', 'n', 1, 1, 60])))
  await assert.rejects(decodeTrip(evil(['ChIJabcde', 'n', 999, 1, 60])))
  for (const id of ['constructor', '__proto__', 'toString']) await assert.rejects(decodeTrip(evil([id, 'n', 1, 1, 60])), id)
  assert.equal((await decodeTrip(evil(['ChIJabcde', 'n', 1, 1, 60]))).days[0].length, 1)
})

test('Kategorien aus Google-Typen', () => {
  assert.deepEqual(['italian_restaurant', 'coffee_shop', 'wine_bar', 'art_museum', 'city_park', 'book_store', 'hotel', 'amusement_park', 'barber_shop'].map(catOf), ['essen', 'cafe', 'bar', 'sehen', 'natur', 'shopping', 'hotel', 'sehen', 'shopping'])
})

const PARIS: [string, number, number, any, any][] = [
  ['Eiffelturm', 48.8584, 2.2945, 'sehen', open(all, 9, 23)], ['Orsay', 48.86, 2.3266, 'sehen', open([0, 2, 3, 4, 5, 6], 9, 18)], ['Louvre', 48.8606, 2.3376, 'sehen', open([0, 1, 3, 4, 5, 6], 9, 18)],
  ['Chapelle', 48.8554, 2.345, 'sehen', open(all, 9, 17)], ['Flore', 48.8541, 2.3326, 'cafe', open(all, 8, 25)], ['Comptoir', 48.852, 2.3387, 'essen', open(all, 12, 23)],
  ['Luxembourg', 48.8462, 2.3372, 'natur', open(all, 8, 17)], ['SacreCoeur', 48.8867, 2.3431, 'sehen', open(all, 6, 22)], ['Bouillon', 48.8825, 2.3373, 'essen', open(all, 12, 24)],
  ['Triomphe', 48.8738, 2.295, 'sehen', open(all, 10, 22)], ['Candelaria', 48.8629, 2.364, 'bar', open(all, 18, 26)], ['Lachaise', 48.8614, 2.3933, 'sehen', open(all, 9, 17)],
]
test('Paris in 3 Tagen: Nachbarn bleiben zusammen, kein Zickzack', () => {
  const l = PARIS.map(([id, lat, lng, cat, periods]) => P(id, lat, lng, { cat, periods }))
  const base = { lat: 48.8841, lng: 2.334 }
  for (const mode of ['WALKING', 'TRANSIT'] as const) {
    const r = autoPlan(l, frames(3), mode, base)
    assert.equal(r.rest.length, 0)
    const show = JSON.stringify(r.days.map(ids))
    const pair = (a: string, b: string) => assert.ok(r.days.some((d) => Math.abs(ids(d).indexOf(a) - ids(d).indexOf(b)) === 1 && ids(d).includes(a) && ids(d).includes(b)), a + ' neben ' + b + ' ' + show)
    pair('SacreCoeur', 'Bouillon')
    pair('Eiffelturm', 'Triomphe')
    r.days.forEach((d) => assert.ok(d.length >= 2, 'fast leerer Tag ' + show))
    const way = r.days.flatMap((d) => d.map((x, k) => estMin(k ? d[k - 1] : base, x, mode))).reduce((x, y) => x + y, 0)
    assert.ok(way < (mode === 'WALKING' ? 400 : 230), 'Weg ' + Math.round(way) + ' ' + show)
    r.days.forEach((d, i) => schedule(d, d.map((s, k) => estMin(k ? d[k - 1] : base, s, mode)), frames(3)[i].start).forEach((x, k) => assert.notEqual(x.status, 'zu', d[k].id + show)))
  }
})

const place = (id: string) => ({ id, name: id, lat: 1, lng: 1, lists: [], added: 1 })
const trip = (over: any = {}) => ({ id: 't', name: 'T', city: 'C', center: { lat: 1, lng: 1 }, start: '2027-01-01', from: '10:00', to: '20:00', mode: 'WALKING', days: [], rest: [], ...over })
test('Speicher: kaputte und bösartige Daten legen die App nicht lahm', () => {
  const x = store.sanitize({ v: 2, places: { a: place('aaaaa'), b: { ...place('b'), id: 'constructor' }, c: { ...place('ccccc'), src: 'javascript:alert(1)', lat: 'x' } }, lists: [], trips: [
    trip({ days: [[{ id: 'constructor', stay: 5 }, { id: 'aaaaa', stay: 5 }, { id: 'aaaaa', stay: 5 }]], rest: [{ id: 'aaaaa' }, { id: 'toString' }] }), trip({ id: 'u', start: ['2027-01-01'] })] })!
  assert.deepEqual(Object.keys(x.places), ['aaaaa'])
  assert.equal(x.trips.length, 1)
  assert.deepEqual([x.trips[0].days, x.trips[0].rest], [[[{ id: 'aaaaa', stay: 5 }]], []])
  assert.equal(store.sanitize({ v: 1 }), null)
  assert.equal(store.sanitize('x'), null)
})
test('Rückgängig nimmt keine neueren Änderungen mit, neue Google-ID wirft Ort nicht raus', () => {
  store.savePlaces([place('ort-a'), place('ort-b')])
  store.removePlace('ort-a')
  store.undo()
  assert.ok(store.get().places['ort-a'])
  store.removePlace('ort-a')
  store.patchPlace('ort-b', { rating: 4 }, true) // Hintergrund: Angebot bleibt
  store.undo()
  assert.ok(store.get().places['ort-a'])
  store.removePlace('ort-a')
  store.patchPlace('ort-b', { note: 'neu' })
  store.undo()
  assert.equal(store.get().places['ort-b'].note, 'neu')
  store.patchPlace('ort-b', { id: 'andere-id', name: 'B2' })
  assert.deepEqual([store.get().places['ort-b'].id, store.get().places['ort-b'].name], ['ort-b', 'B2'])
  store.patchPlace('ort-b', { photo: 'https://places.googleapis.com/x?key=AIzaGEHEIM' })
  assert.ok(!store.backupJson().includes('GEHEIM'))
})
test('Google-Maps-Link', () => {
  assert.equal(mapsLink([], 'WALKING'), null)
  assert.match(mapsLink([{ id: 'x', name: 'A&B' }], 'WALKING')!, /query=A%26B&query_place_id=x/)
  assert.match(mapsLink([{ id: 'x', name: 'A' }, { id: 'y', name: 'B' }], 'TRANSIT')!, /travelmode=transit&origin=A.*destination_place_id=y/)
})

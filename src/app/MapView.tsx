// Die echte Google-Karte. Bekommt Punkte und Linien, kennt sonst nichts von der App.
import { useEffect, useRef, useState } from 'react'
import { lib } from '../atlas/geo.ts'
import type { Cat, LatLng } from '../atlas/geo.ts'

export type Pin = { id: string; lat: number; lng: number; title: string; color: string; label?: string; cat?: Cat; small?: boolean; faded?: boolean }
export type Line = { path: LatLng[]; color: string; dashed?: boolean; faded?: boolean }

// Feste Symbole (24er-Raster), kein fremder Inhalt
const GLYPH: Record<Cat, string> = {
  essen: 'M7 3v7a2 2 0 0 0 4 0V3M9 12v9M17 3c-2 1-3 4-3 7h3zm0 7v11',
  cafe: 'M5 8h11v6a4 4 0 0 1-4 4H9a4 4 0 0 1-4-4zM16 9h2a2 2 0 0 1 0 5h-2M8 2v3M12 2v3',
  bar: 'M5 4h14l-7 8zM12 12v8M8 20h8',
  sehen: 'M4 10h16L12 4zM6 10v8M10 10v8M14 10v8M18 10v8M4 20h16',
  natur: 'M12 3 6 11h3l-4 6h14l-4-6h3zM12 17v4',
  shopping: 'M6 8h12l1 12H5zM9 8a3 3 0 0 1 6 0',
  hotel: 'M3 6v13M3 15h18v4M21 15v-2a4 4 0 0 0-4-4h-6v6M7 12h.01',
  sonst: 'M12 12m-3 0a3 3 0 1 0 6 0a3 3 0 1 0-6 0',
}

function pinEl(p: Pin, active: boolean) {
  const el = document.createElement('div')
  const size = (p.small ? 24 : 32) + (active ? 10 : 0)
  el.style.cssText = `width:${size}px;height:${size}px;border-radius:50%;background:${p.color};color:#fff;font:600 14px Inter,system-ui,sans-serif;display:flex;align-items:center;justify-content:center;border:${active ? 4 : 2.5}px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,.35);cursor:pointer;transform:translateY(50%);opacity:${p.faded && !active ? 0.45 : 1}`
  if (p.label) el.textContent = p.label
  else {
    const ns = 'http://www.w3.org/2000/svg'
    const svg = document.createElementNS(ns, 'svg')
    svg.setAttribute('viewBox', '0 0 24 24')
    svg.setAttribute('width', p.small ? '13' : '17')
    svg.setAttribute('fill', 'none')
    svg.setAttribute('stroke', 'currentColor')
    svg.setAttribute('stroke-width', '2')
    svg.setAttribute('stroke-linecap', 'round')
    svg.setAttribute('stroke-linejoin', 'round')
    const path = document.createElementNS(ns, 'path')
    path.setAttribute('d', GLYPH[p.cat ?? 'sonst'] ?? GLYPH.sonst)
    svg.append(path)
    el.append(svg)
  }
  return el
}

export function MapView({
  ready, center, pins, lines, active, fit, me, pad, onPin, onPoi, onMove, onError,
}: {
  ready: boolean
  center: LatLng
  pins: Pin[]
  lines: Line[]
  active: string | null
  fit: { key: string; pts: LatLng[] }
  me: LatLng | null
  pad: { top: number; bottom: number }
  onPin: (id: string) => void
  onPoi: (id: string) => void
  onMove: (c: LatLng) => void
  onError: (e: unknown) => void
}) {
  const div = useRef<HTMLDivElement>(null)
  const map = useRef<any>(null)
  const marks = useRef<any[]>([])
  const drawn = useRef<any[]>([])
  const meMark = useRef<any>(null)
  const [up, setUp] = useState(false)
  const cb = useRef({ onPin, onPoi, onMove })
  cb.current = { onPin, onPoi, onMove }

  useEffect(() => {
    if (!ready || !div.current || map.current) return
    let off = false
    Promise.all([lib('maps'), lib('marker'), lib('core')])
      .then(([m]) => {
        if (off || !div.current) return
        map.current = new m.Map(div.current, {
          center, zoom: 13, mapId: 'DEMO_MAP_ID', disableDefaultUI: true, clickableIcons: true, gestureHandling: 'greedy', keyboardShortcuts: false,
        })
        map.current.addListener('click', (e: any) => {
          if (!e.placeId) return
          e.stop?.()
          cb.current.onPoi(e.placeId)
        })
        map.current.addListener('idle', () => {
          const c = map.current.getCenter?.()
          if (c) cb.current.onMove({ lat: c.lat(), lng: c.lng() })
        })
        setUp(true)
      })
      .catch(onError)
    return () => {
      off = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready])

  useEffect(() => {
    if (!up) return
    const { AdvancedMarkerElement } = window.google.maps.marker
    marks.current.forEach((m) => (m.map = null))
    marks.current = pins.map((p) => {
      const on = p.id === active
      const m = new AdvancedMarkerElement({
        map: map.current, position: { lat: p.lat, lng: p.lng }, content: pinEl(p, on), title: p.title, zIndex: on ? 99 : p.label ? 10 : 1, gmpClickable: true,
      })
      m.addEventListener('gmp-click', () => cb.current.onPin(p.id))
      return m
    })
  }, [up, pins, active])

  useEffect(() => {
    if (!up) return
    drawn.current.forEach((l) => l.setMap(null))
    drawn.current = lines.map(
      (l) =>
        new window.google.maps.Polyline({
          map: map.current, path: l.path, strokeColor: l.color, strokeWeight: 5, zIndex: l.faded ? 1 : 5,
          strokeOpacity: l.dashed ? 0 : l.faded ? 0.3 : 0.9,
          icons: l.dashed ? [{ icon: { path: 'M 0,-1 0,1', strokeOpacity: l.faded ? 0.3 : 0.9, scale: 3 }, offset: '0', repeat: '14px' }] : undefined,
        }),
    )
  }, [up, lines])

  useEffect(() => {
    if (!up || !fit.pts.length) return
    if (fit.pts.length === 1) {
      map.current.setCenter(fit.pts[0])
      map.current.setZoom(15)
      map.current.panBy(0, (pad.bottom - pad.top) / 2)
      return
    }
    const b = new window.google.maps.LatLngBounds()
    fit.pts.forEach((p) => b.extend({ lat: p.lat, lng: p.lng }))
    map.current.fitBounds(b, { top: pad.top + 28, bottom: pad.bottom + 28, left: 36, right: 36 })
    // Ausschnitt nur bei neuem Anlass setzen, nicht wenn sich die Leiste bewegt
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [up, fit.key])

  useEffect(() => {
    if (!up) return
    if (meMark.current) meMark.current.map = null
    if (!me) return
    const el = document.createElement('div')
    el.style.cssText = 'width:18px;height:18px;border-radius:50%;background:#1D4ED8;border:3px solid #fff;box-shadow:0 0 0 6px rgba(29,78,216,.25);transform:translateY(50%)'
    meMark.current = new window.google.maps.marker.AdvancedMarkerElement({ map: map.current, position: me, content: el, title: 'Dein Standort', zIndex: 200 })
  }, [up, me])

  return <div ref={div} className="absolute inset-0 bg-ground" role="region" aria-label="Karte" />
}

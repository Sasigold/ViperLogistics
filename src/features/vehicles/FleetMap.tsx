/**
 * מפת המיקום של רכב (0246): הסמן החי, המסלול של היום, ונסיעה מודגשת.
 *
 * Leaflet ישיר, כמו ZoneMap: רכיב אחד עם מחזור חיים אימפרטיבי — צייר ונקה.
 * הסמנים הם circleMarker ולא L.marker, כדי לא להיגרר לתמונות ברירת המחדל
 * של Leaflet (שהבאנדלר שובר) ולשמור על צבעי המערכת.
 */
import { useEffect, useRef } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import type { FleetRoutePoint } from '../../types/domain'

const FALLBACK_CENTER: [number, number] = [31.9, 35.0]
const FALLBACK_ZOOM = 8
/** צבעי המערכת (index.css) — Leaflet מצייר SVG ואינו קורא משתני CSS. */
const PRIMARY = '#3563f0'
const SUCCESS = '#16a34a'
const MUTED = '#94a3b8'
/** ברירת מחדל יציבה — מערך חדש בכל רינדור היה מפעיל מחדש את הציור ואת ההתמקדות. */
const NO_POINTS: FleetRoutePoint[] = []

export interface FleetMapMarker {
  lat: number
  lng: number
  label: string
  moving: boolean
}

export function FleetMap({
  marker,
  route = NO_POINTS,
  highlight = NO_POINTS,
  className,
}: {
  /** המיקום החי, אם יש ואם מותר */
  marker?: FleetMapMarker | null
  /** כל נקודות המסלול של הטווח */
  route?: FleetRoutePoint[]
  /** נסיעה אחת מתוכו — מודגשת, והמפה מתמקדת בה */
  highlight?: FleetRoutePoint[]
  className?: string
}) {
  const holder = useRef<HTMLDivElement>(null)
  const map = useRef<L.Map | null>(null)
  const layer = useRef<L.LayerGroup | null>(null)

  useEffect(() => {
    if (!holder.current || map.current) return
    const m = L.map(holder.current, { center: FALLBACK_CENTER, zoom: FALLBACK_ZOOM })
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '© OpenStreetMap',
      maxZoom: 18,
    }).addTo(m)
    layer.current = L.layerGroup().addTo(m)
    map.current = m
    // מפה שנולדת בתוך טאב שרק נפתח נמדדת באפס — ראו ZoneMap.
    setTimeout(() => m.invalidateSize(), 0)
    return () => {
      m.remove()
      map.current = null
    }
  }, [])

  useEffect(() => {
    const g = layer.current
    const m = map.current
    if (!g || !m) return
    g.clearLayers()
    const bounds = L.latLngBounds([])

    const line = route.map((p) => [p.latitude, p.longitude] as [number, number])
    if (line.length > 1) {
      L.polyline(line, { color: highlight.length ? MUTED : PRIMARY, weight: 3, opacity: 0.8 }).addTo(g)
      line.forEach((p) => bounds.extend(p))
    }

    const focus = highlight.map((p) => [p.latitude, p.longitude] as [number, number])
    if (focus.length > 1) {
      L.polyline(focus, { color: PRIMARY, weight: 5 }).addTo(g)
      L.circleMarker(focus[0], { radius: 6, color: PRIMARY, fillColor: '#fff', fillOpacity: 1, weight: 3 })
        .bindTooltip('התחלה', { direction: 'top' })
        .addTo(g)
      L.circleMarker(focus[focus.length - 1], { radius: 6, color: PRIMARY, fillColor: PRIMARY, fillOpacity: 1 })
        .bindTooltip('סוף', { direction: 'top' })
        .addTo(g)
    }

    if (marker) {
      const color = marker.moving ? SUCCESS : PRIMARY
      L.circleMarker([marker.lat, marker.lng], { radius: 14, color, weight: 0, fillColor: color, fillOpacity: 0.18 }).addTo(g)
      L.circleMarker([marker.lat, marker.lng], { radius: 7, color: '#fff', weight: 2, fillColor: color, fillOpacity: 1 })
        .bindTooltip(marker.label, { direction: 'top', permanent: false })
        .addTo(g)
    }

    if (focus.length > 1) {
      m.fitBounds(L.latLngBounds(focus), { padding: [32, 32], maxZoom: 16 })
    } else if (bounds.isValid()) {
      if (marker) bounds.extend([marker.lat, marker.lng])
      m.fitBounds(bounds, { padding: [32, 32], maxZoom: 16 })
    } else if (marker) {
      m.setView([marker.lat, marker.lng], 15)
    }
  }, [marker, route, highlight])

  return <div ref={holder} className={className ?? 'h-80 w-full overflow-hidden rounded-xl border border-line'} />
}

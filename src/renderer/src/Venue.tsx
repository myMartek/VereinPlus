/** Spielstätten: kleine Zeile im Spielplan, Knöpfe zu Apple Karten und Google Maps, Kartenvorschau von OpenStreetMap */
import { useEffect, useState } from 'react'
import { mapsLinks, venueOf } from '../../shared/nuliga'
import type { Fixture } from '../../shared/types'
import { Icon, useApp } from './ui'

/** Ort aus "Straße Nr, PLZ Ort": nur der Ort */
export function venuePlace(adresse: string): string {
  const last = adresse.split(',').pop()?.trim() ?? ''
  return last.replace(/^\d{4,5}\s+/, '')
}

/** Kleine Zeile mit Spielstätte (Name, Ort); ein Klick öffnet die Route in der Karten-App des Systems */
export function VenueLine({ fixture }: { fixture: Fixture }) {
  const { state } = useApp()
  const v = venueOf(state.schedule, fixture)
  if (!v) return null
  const links = mapsLinks(v.adresse || v.name)
  const apple = state.platform === 'darwin'
  const place = venuePlace(v.adresse)
  return (
    <button
      className="venue-line"
      title={`${[v.name, v.adresse].filter(Boolean).join(', ')}\nRoute in ${apple ? 'Apple Karten' : 'Google Maps'} öffnen`}
      onClick={(e) => {
        e.stopPropagation()
        void window.api.openExternal(apple ? links.apple : links.google)
      }}
    >
      <Icon name="pin" size={11} />
      <span>{[v.name, place].filter(Boolean).join(' · ')}</span>
    </button>
  )
}

/** Knöpfe „Apple Karten“ und „Google Maps“ mit Route zur Adresse */
export function MapsButtons({ adresse, small }: { adresse: string; small?: boolean }) {
  const links = mapsLinks(adresse)
  return (
    <span className="inline" style={{ gap: 6 }}>
      <button className={'btn' + (small ? ' small' : '')} onClick={() => void window.api.openExternal(links.apple)}>
        Apple Karten
      </button>
      <button className={'btn' + (small ? ' small' : '')} onClick={() => void window.api.openExternal(links.google)}>
        Google Maps
      </button>
    </span>
  )
}

const geocoded = new Map<string, { lat: number; lon: number } | null>()

/** Kartenvorschau mit Markierung; die Adresse wird im Hauptprozess über OpenStreetMap Nominatim gesucht */
export function OsmMap({ adresse }: { adresse: string }) {
  const [pos, setPos] = useState<{ lat: number; lon: number } | null | undefined>(() => geocoded.get(adresse))
  useEffect(() => {
    if (!adresse) return setPos(null)
    if (geocoded.has(adresse)) return setPos(geocoded.get(adresse))
    let alive = true
    setPos(undefined)
    window.api
      .geocode(adresse)
      .catch(() => null)
      .then((p) => {
        geocoded.set(adresse, p)
        if (alive) setPos(p)
      })
    return () => {
      alive = false
    }
  }, [adresse])

  if (pos === undefined)
    return (
      <div className="osm-map placeholder">
        <span className="spinner" /> Karte wird geladen …
      </div>
    )
  if (!pos) return <div className="osm-map placeholder faint">Für diese Adresse gibt es keine Kartenvorschau.</div>
  const dLat = 0.0035
  const dLon = 0.006
  const bbox = [pos.lon - dLon, pos.lat - dLat, pos.lon + dLon, pos.lat + dLat].map((n) => n.toFixed(5)).join(',')
  const src = `https://www.openstreetmap.org/export/embed.html?bbox=${bbox}&layer=mapnik&marker=${pos.lat.toFixed(5)},${pos.lon.toFixed(5)}`
  const big = `https://www.openstreetmap.org/?mlat=${pos.lat.toFixed(5)}&mlon=${pos.lon.toFixed(5)}#map=17/${pos.lat.toFixed(5)}/${pos.lon.toFixed(5)}`
  return (
    <div>
      <iframe
        className="osm-map"
        title="Karte"
        src={src}
        loading="lazy"
        referrerPolicy="no-referrer-when-downgrade"
        sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox"
      />
      <div className="faint osm-credit">
        Karte © OpenStreetMap-Mitwirkende ·{' '}
        <button className="link" onClick={() => void window.api.openExternal(big)}>
          Größere Karte
        </button>
      </div>
    </div>
  )
}

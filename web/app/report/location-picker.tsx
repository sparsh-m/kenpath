'use client';

import 'maplibre-gl/dist/maplibre-gl.css';
import type { Map, Marker } from 'maplibre-gl';
import { useEffect, useRef, useState } from 'react';

type Place = { lng: number; lat: number; accuracy: number | null };
type Labels = Record<'locationLabel' | 'locating' | 'locationFound' | 'tapMap' | 'locationChosen' | 'noMap' | 'noLocation', string>;

const MUMBAI: [number, number] = [72.8777, 19.076];

/** Takes the location from the phone. Only if that fails can a point be tapped on the map. */
export function LocationPicker({ labels, byTapOnly = false }: { labels: Labels; byTapOnly?: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<Place | null>(null);
  const [status, setStatus] = useState<keyof Labels>('locating');
  const [noMap, setNoMap] = useState(false);

  useEffect(() => {
    let map: Map | undefined;
    let marker: Marker | undefined;
    let gone = false;
    let found: Place | undefined;
    let showOnMap = () => {};

    // The phone's location and the map are independent: neither waits for the other.
    const byHand = () => {
      if (gone) return;
      setStatus('tapMap');
    };
    // An officer registering someone else's complaint is not standing where the problem is.
    if (byTapOnly || !navigator.geolocation) byHand();
    else {
      navigator.geolocation.getCurrentPosition(
        ({ coords }) => {
          if (gone) return;
          found = { lng: coords.longitude, lat: coords.latitude, accuracy: coords.accuracy };
          setPlace(found);
          setStatus('locationFound');
          showOnMap();
        },
        byHand,
        { enableHighAccuracy: true, timeout: 10_000 },
      );
    }

    (async () => {
      const { default: maplibre } = await import('maplibre-gl');
      if (gone || !box.current) return;
      map = new maplibre.Map({
        container: box.current,
        center: MUMBAI,
        zoom: 10,
        attributionControl: { compact: false },
        style: {
          version: 8,
          sources: {
            osm: {
              type: 'raster',
              tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
              tileSize: 256,
              maxzoom: 19,
              attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
            },
          },
          layers: [{ id: 'osm', type: 'raster', source: 'osm' }],
        },
      });
      map.on('error', (ev) => {
        if (!gone && !(ev as { sourceId?: string }).sourceId) setNoMap(true);
      });
      const mark = (p: Place) => {
        marker ??= new maplibre.Marker().setLngLat([p.lng, p.lat]).addTo(map!);
        marker.setLngLat([p.lng, p.lat]);
      };
      showOnMap = () => {
        mark(found!);
        map!.jumpTo({ center: [found!.lng, found!.lat], zoom: 16 });
      };
      if (found) showOnMap();
      map.on('click', (e) => {
        const p = { lng: e.lngLat.lng, lat: e.lngLat.lat, accuracy: null };
        mark(p);
        setPlace(p);
        setStatus('locationChosen');
      });
    })().catch(() => {
      if (!gone) setNoMap(true);
    });

    return () => {
      gone = true;
      map?.remove();
    };
  }, [byTapOnly]);

  return (
    <div>
      <p>{labels.locationLabel}</p>
      <p role="status" className="text-sm text-slate-600">
        {noMap && status === 'tapMap' ? labels.noLocation : labels[status]}
      </p>
      {noMap && <p className="text-sm text-slate-600">{labels.noMap}</p>}
      <div ref={box} hidden={noMap} className="mt-1 h-72 w-full overflow-hidden rounded-md border border-slate-300" />
      <input type="hidden" name="lng" value={place?.lng ?? ''} />
      <input type="hidden" name="lat" value={place?.lat ?? ''} />
      <input type="hidden" name="accuracy" value={place?.accuracy ?? ''} />
    </div>
  );
}

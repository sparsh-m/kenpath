'use client';

import 'maplibre-gl/dist/maplibre-gl.css';
import type { Map, Marker } from 'maplibre-gl';
import { useCallback, useEffect, useRef, useState } from 'react';

export type PickedPlace = { lng: number; lat: number; accuracy: number | null };

type Labels = Record<
  'locationLabel' | 'locating' | 'locationFound' | 'tapMap' | 'locationChosen' | 'noMap' | 'noLocation',
  string
> & {
  mapPinHint?: string;
  useMyLocation?: string;
  insideMumbai?: string;
  outsideMumbai?: string;
};

const MUMBAI: [number, number] = [72.8777, 19.076];

// Rough bounding box for proactive UX feedback only; exact ward polygon check happens on the server.
function looksInsideMumbai(p: PickedPlace) {
  return p.lat >= 18.85 && p.lat <= 19.35 && p.lng >= 72.72 && p.lng <= 73.02;
}

/** Takes the location from the phone or lets the user tap/adjust the pin directly on the map. */
export function LocationPicker({
  labels,
  byTapOnly = false,
  hideHeading = false,
  onLocationChange,
}: {
  labels: Labels;
  byTapOnly?: boolean;
  hideHeading?: boolean;
  onLocationChange?: (place: PickedPlace | null) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const mapRef = useRef<Map | undefined>(undefined);
  const markerRef = useRef<Marker | undefined>(undefined);
  const markFnRef = useRef<((p: PickedPlace, fly?: boolean) => void) | undefined>(undefined);

  const [place, setPlace] = useState<PickedPlace | null>(null);
  const [status, setStatus] = useState<'locating' | 'locationFound' | 'tapMap' | 'locationChosen'>('locating');
  const [noMap, setNoMap] = useState(false);
  const [relocating, setRelocating] = useState(false);

  const updatePlace = useCallback(
    (p: PickedPlace | null) => {
      setPlace(p);
      onLocationChange?.(p);
    },
    [onLocationChange],
  );

  const locateNow = useCallback(() => {
    if (!navigator.geolocation) {
      setStatus('tapMap');
      return;
    }
    setRelocating(true);
    setStatus('locating');
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        const found: PickedPlace = { lng: coords.longitude, lat: coords.latitude, accuracy: coords.accuracy };
        setRelocating(false);
        setStatus('locationFound');
        updatePlace(found);
        markFnRef.current?.(found, true);
      },
      () => {
        setRelocating(false);
        setStatus('tapMap');
      },
      { enableHighAccuracy: true, timeout: 10_000 },
    );
  }, [updatePlace]);

  useEffect(() => {
    let map: Map | undefined;
    let gone = false;
    let found: PickedPlace | undefined;

    const byHand = () => {
      if (gone) return;
      setStatus('tapMap');
    };

    if (byTapOnly || !navigator.geolocation) {
      byHand();
    } else {
      navigator.geolocation.getCurrentPosition(
        ({ coords }) => {
          if (gone) return;
          found = { lng: coords.longitude, lat: coords.latitude, accuracy: coords.accuracy };
          setStatus('locationFound');
          updatePlace(found);
          markFnRef.current?.(found, true);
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
      mapRef.current = map;
      map.on('error', (ev) => {
        if (!gone && !(ev as { sourceId?: string }).sourceId) setNoMap(true);
      });
      const mark = (p: PickedPlace, fly = false) => {
        if (!map) return;
        markerRef.current ??= new maplibre.Marker().setLngLat([p.lng, p.lat]).addTo(map);
        markerRef.current.setLngLat([p.lng, p.lat]);
        if (fly) map.jumpTo({ center: [p.lng, p.lat], zoom: 16 });
      };
      markFnRef.current = mark;
      if (found) mark(found, true);
      map.on('click', (e) => {
        const p: PickedPlace = { lng: e.lngLat.lng, lat: e.lngLat.lat, accuracy: null };
        mark(p, false);
        updatePlace(p);
        setStatus('locationChosen');
      });
    })().catch(() => {
      if (!gone) setNoMap(true);
    });

    return () => {
      gone = true;
      map?.remove();
      mapRef.current = undefined;
      markerRef.current = undefined;
      markFnRef.current = undefined;
    };
  }, [byTapOnly, updatePlace]);

  const inside = place ? looksInsideMumbai(place) : null;

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          {!hideHeading && <p className="text-sm font-medium text-slate-800">{labels.locationLabel}</p>}
          <p role="status" className="text-sm text-slate-600">
            {noMap && status === 'tapMap' ? labels.noLocation : labels[status]}
          </p>
        </div>
        {!byTapOnly && labels.useMyLocation && (
          <button
            type="button"
            onClick={locateNow}
            disabled={relocating}
            className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-800 transition hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-slate-900/15 disabled:opacity-50"
          >
            <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.75" className="h-4 w-4" aria-hidden="true">
              <circle cx="10" cy="10" r="3" />
              <path d="M10 2v2M10 16v2M2 10h2M16 10h2" strokeLinecap="round" />
            </svg>
            {relocating ? labels.locating : labels.useMyLocation}
          </button>
        )}
      </div>

      {noMap && <p className="text-sm text-slate-600">{labels.noMap}</p>}

      <div hidden={noMap} className="relative overflow-hidden rounded-xl border border-slate-300">
        {labels.mapPinHint && (
          <p className="pointer-events-none absolute top-2 left-2 z-10 rounded-full bg-white/95 px-3 py-1 text-xs font-medium text-slate-800 shadow-sm ring-1 ring-slate-200">
            {labels.mapPinHint}
          </p>
        )}
        <div ref={box} className="h-72 w-full" />
      </div>

      {place && inside === true && labels.insideMumbai && (
        <p role="status" className="inline-flex items-center gap-2 rounded-lg bg-emerald-50 px-3 py-1 text-xs font-medium text-emerald-900">
          <span className="h-2 w-2 rounded-full bg-emerald-600" aria-hidden="true" />
          {labels.insideMumbai}
        </p>
      )}
      {place && inside === false && labels.outsideMumbai && (
        <p role="alert" className="inline-flex items-center gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-950">
          <span className="h-2 w-2 shrink-0 rounded-full bg-amber-600" aria-hidden="true" />
          {labels.outsideMumbai}
        </p>
      )}

      <input type="hidden" name="lng" value={place?.lng ?? ''} />
      <input type="hidden" name="lat" value={place?.lat ?? ''} />
      <input type="hidden" name="accuracy" value={place?.accuracy ?? ''} />
    </div>
  );
}

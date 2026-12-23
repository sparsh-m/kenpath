'use client';

import 'maplibre-gl/dist/maplibre-gl.css';
import type { Map } from 'maplibre-gl';
import { useEffect, useRef, useState } from 'react';

export type SpotPin = {
  id: string;
  lng: number;
  lat: number;
  title: string;
  count: number;
  activeCount: number;
};

/** Interactive MapLibre map plotting repeat complaint spot centroids for the Ward Officer (W4, X3). */
export function SpotsMap({ spots, failed }: { spots: SpotPin[]; failed: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [broken, setBroken] = useState(false);
  const serialized = JSON.stringify(spots);

  useEffect(() => {
    let map: Map | undefined;
    let gone = false;
    (async () => {
      const { default: maplibre } = await import('maplibre-gl');
      if (gone || !box.current) return;
      const items = JSON.parse(serialized) as SpotPin[];
      const center: [number, number] = items.length > 0 ? [items[0].lng, items[0].lat] : [72.8777, 19.076];
      map = new maplibre.Map({
        container: box.current,
        center,
        zoom: 12,
        attributionControl: { compact: false },
        style: {
          version: 8,
          sources: {
            osm: {
              type: 'raster',
              tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
              tileSize: 256,
              attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
            },
          },
          layers: [{ id: 'osm', type: 'raster', source: 'osm' }],
        },
      });
      map.on('error', (ev) => {
        if (!gone && !(ev as { sourceId?: string }).sourceId) setBroken(true);
      });
      map.addControl(new maplibre.NavigationControl({ showCompass: false }));

      if (items.length > 0) {
        const bounds = new maplibre.LngLatBounds();
        for (const s of items) {
          bounds.extend([s.lng, s.lat]);
          const el = document.createElement('div');
          el.className =
            'flex h-8 w-8 items-center justify-center rounded-full border-2 border-white text-xs font-bold text-white shadow ' +
            (s.activeCount > 0 ? 'bg-red-600' : 'bg-slate-600');
          el.textContent = String(s.count);
          el.title = s.title;
          new maplibre.Marker({ element: el })
            .setLngLat([s.lng, s.lat])
            .setPopup(new maplibre.Popup({ offset: 16 }).setText(`${s.title} (${s.count})`))
            .addTo(map);
        }
        if (items.length > 1) {
          map.fitBounds(bounds, { padding: 48, maxZoom: 15 });
        } else {
          map.setCenter([items[0].lng, items[0].lat]);
          map.setZoom(14);
        }
      }
    })().catch(() => {
      if (!gone) setBroken(true);
    });
    return () => {
      gone = true;
      map?.remove();
    };
  }, [serialized]);

  if (broken) return <p className="text-sm text-slate-600">{failed}</p>;
  return <div ref={box} className="h-72 w-full overflow-hidden rounded-xl border border-slate-200 bg-slate-100" />;
}

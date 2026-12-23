'use client';

import 'maplibre-gl/dist/maplibre-gl.css';
import type { Map } from 'maplibre-gl';
import { useEffect, useRef, useState } from 'react';

/** Shows where a complaint is. Drawn only once its card is opened. */
export function PointMap({ lng, lat, failed }: { lng: number; lat: number; failed: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [broken, setBroken] = useState(false);

  useEffect(() => {
    let map: Map | undefined;
    let gone = false;
    (async () => {
      const { default: maplibre } = await import('maplibre-gl');
      if (gone || !box.current) return;
      map = new maplibre.Map({
        container: box.current,
        center: [lng, lat],
        zoom: 15,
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
      // Swiping belongs to the carousel, so the map does not pan by dragging.
      map.dragPan.disable();
      map.addControl(new maplibre.NavigationControl({ showCompass: false }));
      new maplibre.Marker().setLngLat([lng, lat]).addTo(map);
    })().catch(() => {
      if (!gone) setBroken(true);
    });
    return () => {
      gone = true;
      map?.remove();
    };
  }, [lng, lat]);

  return broken ? <p className="text-sm text-slate-600">{failed}</p> : <div ref={box} className="h-48 w-full overflow-hidden rounded-md border border-slate-300" />;
}

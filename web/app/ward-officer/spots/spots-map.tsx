'use client';

import dynamic from 'next/dynamic';
import { useState } from 'react';
import { plainButton } from '../../ui';

export type SpotPin = {
  id: string;
  lng: number;
  lat: number;
  title: string;
  count: number;
  activeCount: number;
};

const SpotsMapCanvas = dynamic(
  () => import('./spots-map-canvas').then((m) => m.SpotsMapCanvas),
  { ssr: false },
);

/** Defers MapLibre JS and CSS until the Ward Officer taps to open the map (D104). */
export function SpotsMap({
  spots,
  failed,
  showLabel,
}: {
  spots: SpotPin[];
  failed: string;
  showLabel: string;
}) {
  const [shown, setShown] = useState(false);

  if (shown) {
    return <SpotsMapCanvas spots={spots} failed={failed} />;
  }

  return (
    <div className="flex h-24 items-center justify-center rounded-xl border border-dashed border-slate-300 bg-slate-50">
      <button type="button" onClick={() => setShown(true)} className={plainButton}>
        {showLabel}
      </button>
    </div>
  );
}

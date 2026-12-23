'use client';

import { useMemo, useState } from 'react';

export type TrackerCategory = {
  code: string;
  label: string;
};

export type TrackerWeek = {
  key: string;
  monthLabel: string;
  axisLabel: string;
  rangeLabel: string;
  isCurrent: boolean;
  total: number;
  counts: Record<string, number>;
};

const CATEGORY_COLORS: Record<string, string> = {
  roads: '#f472b6', // pink-400
  garbage: '#5eead4', // teal-300
  drains: '#fb923c', // orange-400
  water: '#60a5fa', // blue-400
  streetlights: '#facc15', // yellow-400
  encroachment: '#c084fc', // purple-400
  health_pests: '#34d399', // emerald-400
  trees_gardens: '#a3e635', // lime-400
  toilets: '#38bdf8', // sky-400
  licence_nuisance: '#f87171', // red-400
};

const FALLBACK_HEX = '#94a3b8';

function niceMax(value: number) {
  if (value <= 10) return 10;
  if (value <= 50) return Math.ceil(value / 10) * 10;
  if (value <= 100) return Math.ceil(value / 25) * 25;
  if (value <= 400) return Math.ceil(value / 80) * 80;
  if (value <= 1000) return Math.ceil(value / 200) * 200;
  return Math.ceil(value / 250) * 250;
}

function formatTick(value: number) {
  if (value >= 1000) {
    const k = value / 1000;
    return Number.isInteger(k) ? `${k}k` : `${k.toFixed(1)}k`;
  }
  return String(value);
}

export function SolvedHistogram({
  weeks,
  categories,
  totalSolved,
  locale,
  heading,
  subtitle,
  totalLabel,
  linearLabel,
  logLabel,
  inProgressLabel,
  emptyLabel,
}: {
  weeks: TrackerWeek[];
  categories: TrackerCategory[];
  totalSolved: number;
  locale: string;
  heading: string;
  subtitle: string;
  totalLabel: string;
  linearLabel: string;
  logLabel: string;
  inProgressLabel: string;
  emptyLabel: string;
}) {
  const [scale, setScale] = useState<'linear' | 'log'>('linear');
  const defaultIdx = Math.max(0, weeks.length >= 2 ? weeks.length - 2 : weeks.length - 1);
  const [selectedIdx, setSelectedIdx] = useState<number>(defaultIdx);
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [activeCategory, setActiveCategory] = useState<string | null>(null);

  const numFmt = useMemo(() => new Intl.NumberFormat(locale), [locale]);

  const barTotals = useMemo(
    () => weeks.map((w) => (activeCategory ? w.counts[activeCategory] ?? 0 : w.total)),
    [weeks, activeCategory],
  );

  const rawMax = Math.max(1, ...barTotals);
  const linearMax = niceMax(rawMax);
  const logMax = Math.max(1, Math.log10(Math.max(10, rawMax) + 1));

  const yTicks = useMemo(() => {
    if (scale === 'log') {
      const candidates = [1000, 100, 10, 0].filter((v) => v === 0 || v <= Math.max(100, rawMax * 1.3));
      return candidates.map((value) => ({
        value,
        label: formatTick(value),
        posPct: (Math.log10(value + 1) / logMax) * 100,
      }));
    }
    const step = linearMax / 4;
    return [4, 3, 2, 1, 0].map((i) => {
      const value = Math.round(step * i);
      return {
        value,
        label: formatTick(value),
        posPct: (i / 4) * 100,
      };
    });
  }, [scale, linearMax, logMax, rawMax]);

  const toHeightPct = (value: number) => {
    if (value <= 0) return 0;
    if (scale === 'log') {
      return Math.min(100, Math.max(2, (Math.log10(value + 1) / logMax) * 100));
    }
    return Math.min(100, Math.max(1.5, (value / linearMax) * 100));
  };

  // Fixed minimum spacing between X-axis labels so they NEVER overlap on desktop or mobile.
  const desktopLabelIndices = useMemo(() => {
    const set = new Set<number>();
    const count = weeks.length;
    if (count <= 6) {
      for (let i = 0; i < count; i++) set.add(i);
      return set;
    }
    const step = Math.max(8, Math.floor((count - 1) / 5));
    for (let i = 0; i < count - 4; i += step) set.add(i);
    return set;
  }, [weeks.length]);

  const mobileLabelIndices = useMemo(() => {
    const set = new Set<number>();
    const count = weeks.length;
    if (count <= 4) {
      for (let i = 0; i < count; i++) set.add(i);
      return set;
    }
    const step = Math.max(14, Math.floor((count - 1) / 3));
    for (let i = 0; i < count - 6; i += step) set.add(i);
    return set;
  }, [weeks.length]);

  const inspectedIdx = hoveredIdx ?? selectedIdx;
  const inspectedWeek = weeks[inspectedIdx] ?? weeks[weeks.length - 1];
  const inspectedTotal = activeCategory
    ? (inspectedWeek?.counts[activeCategory] ?? 0)
    : (inspectedWeek?.total ?? 0);

  const inspectedSegments = useMemo(() => {
    if (!inspectedWeek) return [];
    return categories
      .filter((c) => !activeCategory || c.code === activeCategory)
      .map((c) => ({ ...c, count: inspectedWeek.counts[c.code] ?? 0 }))
      .filter((c) => c.count > 0)
      .sort((a, b) => b.count - a.count);
  }, [inspectedWeek, categories, activeCategory]);

  const pickIndexFromPointer = (clientX: number, rect: DOMRect) => {
    if (weeks.length === 0 || rect.width === 0) return;
    const rel = Math.max(0, Math.min(0.9999, (clientX - rect.left) / rect.width));
    const idx = Math.floor(rel * weeks.length);
    setHoveredIdx(idx);
    setSelectedIdx(idx);
  };

  return (
    <section
      aria-labelledby="solved-tracker-heading"
      className="flex h-full min-w-0 flex-col justify-between overflow-hidden rounded-3xl bg-[#0b0f14] p-6 text-slate-100 shadow-sm sm:p-8"
    >
      {/* Header — quiet controls, clear title hierarchy, no nested border clutter */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <svg
              className="h-5 w-5 shrink-0 text-slate-300"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              aria-hidden
            >
              <path strokeLinecap="round" strokeLinejoin="round" d="M4 20h16M7 16v-5m5 5V7m5 9v-8" />
            </svg>
            <h2 id="solved-tracker-heading" className="text-xl font-bold tracking-tight text-white">
              {heading}
            </h2>
          </div>
          <p className="mt-1 text-sm text-slate-300">{subtitle}</p>
        </div>

        <div className="flex shrink-0 items-center gap-4">
          <div className="flex items-baseline gap-2">
            <span className="text-xs font-medium text-slate-400">{totalLabel}</span>
            <span className="text-lg font-bold tabular-nums text-emerald-400">{numFmt.format(totalSolved)}</span>
          </div>

          <div
            role="group"
            aria-label="Scale"
            className="inline-flex items-center rounded-lg bg-slate-900 p-1 text-xs"
          >
            <button
              type="button"
              aria-pressed={scale === 'linear'}
              onClick={() => setScale('linear')}
              className={`min-h-6 rounded px-2 font-medium transition ${
                scale === 'linear' ? 'bg-slate-800 text-amber-300' : 'text-slate-300 hover:text-white'
              }`}
            >
              {linearLabel}
            </button>
            <button
              type="button"
              aria-pressed={scale === 'log'}
              onClick={() => setScale('log')}
              className={`min-h-6 rounded px-2 font-medium transition ${
                scale === 'log' ? 'bg-slate-800 text-amber-300' : 'text-slate-300 hover:text-white'
              }`}
            >
              {logLabel}
            </button>
          </div>
        </div>
      </div>

      {totalSolved === 0 ? (
        <p className="py-12 text-center text-sm text-slate-300">{emptyLabel}</p>
      ) : (
        <div className="mt-8 space-y-6">
          {/* Dense 52-week stacked bar chart — immediately visible at full height on first paint */}
          <div className="flex min-w-0 gap-3">
            {/* Y-axis ticks */}
            <div
              aria-hidden
              className="relative h-48 w-8 shrink-0 text-right text-xs font-medium tabular-nums text-slate-300 sm:h-64"
            >
              {yTicks.map((tick) => (
                <span
                  key={tick.value}
                  className={`absolute right-0 leading-none ${
                    tick.posPct === 0
                      ? 'translate-y-0'
                      : tick.posPct === 100
                        ? 'translate-y-full'
                        : 'translate-y-1/2'
                  }`}
                  style={{ bottom: `${tick.posPct}%` }}
                >
                  {tick.label}
                </span>
              ))}
            </div>

            {/* Plot + X-axis */}
            <div className="min-w-0 flex-1">
              <div
                role="slider"
                tabIndex={0}
                aria-label={heading}
                aria-valuemin={1}
                aria-valuemax={weeks.length}
                aria-valuenow={inspectedIdx + 1}
                aria-valuetext={inspectedWeek ? `${inspectedWeek.rangeLabel}: ${numFmt.format(inspectedTotal)}` : undefined}
                className="relative h-48 w-full cursor-crosshair select-none rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-300/70 sm:h-64"
                onMouseMove={(e) => pickIndexFromPointer(e.clientX, e.currentTarget.getBoundingClientRect())}
                onMouseLeave={() => setHoveredIdx(null)}
                onClick={(e) => pickIndexFromPointer(e.clientX, e.currentTarget.getBoundingClientRect())}
                onTouchMove={(e) => {
                  const touch = e.touches[0];
                  if (touch) pickIndexFromPointer(touch.clientX, e.currentTarget.getBoundingClientRect());
                }}
                onKeyDown={(e) => {
                  if (e.key === 'ArrowLeft') {
                    e.preventDefault();
                    setSelectedIdx((prev) => Math.max(0, prev - 1));
                  } else if (e.key === 'ArrowRight') {
                    e.preventDefault();
                    setSelectedIdx((prev) => Math.min(weeks.length - 1, prev + 1));
                  } else if (e.key === 'Home') {
                    e.preventDefault();
                    setSelectedIdx(0);
                  } else if (e.key === 'End') {
                    e.preventDefault();
                    setSelectedIdx(Math.max(0, weeks.length - 1));
                  }
                }}
              >
                {/* Horizontal gridlines */}
                <div aria-hidden className="pointer-events-none absolute inset-0">
                  {yTicks.map((tick) => (
                    <div
                      key={tick.value}
                      className={`absolute inset-x-0 border-t ${
                        tick.value === 0 ? 'border-slate-700' : 'border-slate-800/80'
                      }`}
                      style={{ bottom: `${tick.posPct}%` }}
                    />
                  ))}
                </div>

                {/* 52 weekly stacked bars */}
                <div aria-hidden className="relative flex h-full w-full min-w-0 items-end gap-[1px] sm:gap-[2px]">
                  {weeks.map((week, idx) => {
                    const barTotal = barTotals[idx] ?? 0;
                    const heightPct = toHeightPct(barTotal);
                    const isFocused = idx === inspectedIdx;
                    const dimmed = hoveredIdx !== null && hoveredIdx !== idx;

                    const stack = categories
                      .filter((c) => !activeCategory || c.code === activeCategory)
                      .map((c) => ({ code: c.code, count: week.counts[c.code] ?? 0 }))
                      .filter((s) => s.count > 0);

                    return (
                      <div
                        key={week.key}
                        className={`relative flex h-full min-w-0 flex-1 flex-col items-stretch justify-end ${
                          isFocused ? 'z-10' : ''
                        }`}
                      >
                        {isFocused && (
                          <span
                            className="pointer-events-none absolute inset-y-0 inset-x-[-1px] bg-white/10"
                          />
                        )}

                        <div
                          className={`relative flex w-full flex-col-reverse overflow-hidden rounded-t-[2px] transition-opacity duration-150 ${
                            dimmed ? 'opacity-45' : 'opacity-100'
                          } ${isFocused ? 'ring-1 ring-white/80' : ''}`}
                          style={{ height: `${heightPct}%` }}
                        >
                          {stack.map((seg) => {
                            const hex = CATEGORY_COLORS[seg.code] ?? FALLBACK_HEX;
                            const pct = (seg.count / Math.max(1, barTotal)) * 100;
                            return (
                              <span
                                key={seg.code}
                                className="block w-full border-t border-[#0b0f14]/50 first:border-t-0"
                                style={{
                                  height: `${pct}%`,
                                  backgroundColor: hex,
                                }}
                              />
                            );
                          })}

                          {/* Diagonal hatch for the current in-progress week */}
                          {week.isCurrent && (
                            <span
                              className="pointer-events-none absolute inset-0 opacity-65"
                              style={{
                                backgroundImage:
                                  'repeating-linear-gradient(-45deg, rgba(15,23,42,0.78) 0px, rgba(15,23,42,0.78) 3px, rgba(148,163,184,0.32) 3px, rgba(148,163,184,0.32) 6px)',
                              }}
                            />
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* X-axis month labels — strictly non-overlapping with full Devanagari headroom */}
              <div className="relative mt-2 h-6 text-xs font-medium tabular-nums text-slate-300">
                {weeks.map((week, idx) => {
                  const showDesktop = desktopLabelIndices.has(idx);
                  const showMobile = mobileLabelIndices.has(idx);
                  if (!showDesktop && !showMobile) return null;
                  const leftPct = ((idx + 0.5) / Math.max(1, weeks.length)) * 100;
                  const align = idx === 0 ? 'translate-x-0' : '-translate-x-1/2';
                  return (
                    <span
                      key={week.key}
                      className={`absolute top-0 whitespace-nowrap leading-normal ${align} ${
                        showMobile ? 'inline' : 'hidden sm:inline'
                      }`}
                      style={{ left: `${leftPct}%` }}
                    >
                      {week.monthLabel}
                    </span>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Inspected week breakdown — hairline divider, no nested card box */}
          {inspectedWeek && (
            <div className="border-t border-slate-800 pt-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-semibold text-white">{inspectedWeek.rangeLabel}</span>
                  {inspectedWeek.isCurrent && (
                    <span className="rounded bg-amber-400/15 px-2 py-1 text-xs font-medium text-amber-200">
                      {inProgressLabel}
                    </span>
                  )}
                </div>
                <span className="text-sm font-bold tabular-nums text-emerald-400">
                  {numFmt.format(inspectedTotal)}
                </span>
              </div>

              {inspectedSegments.length > 0 && (
                <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-2 text-xs text-slate-200">
                  {inspectedSegments.slice(0, 6).map((seg) => (
                    <li key={seg.code} className="inline-flex items-center gap-2">
                      <span
                        className="h-2 w-2 shrink-0 rounded-full"
                        style={{ backgroundColor: CATEGORY_COLORS[seg.code] ?? FALLBACK_HEX }}
                        aria-hidden
                      />
                      <span>{seg.label}</span>
                      <span className="font-semibold tabular-nums text-white">{numFmt.format(seg.count)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {/* Quiet interactive category legend — clean surface, zero border clutter */}
          <div className="flex flex-wrap gap-x-3 gap-y-1 border-t border-slate-800/70 pt-4">
            {categories.map((cat) => {
              const hex = CATEGORY_COLORS[cat.code] ?? FALLBACK_HEX;
              const isSelected = activeCategory === cat.code;
              const isMuted = activeCategory !== null && !isSelected;
              return (
                <button
                  key={cat.code}
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => setActiveCategory((prev) => (prev === cat.code ? null : cat.code))}
                  className={`inline-flex min-h-6 items-center gap-2 rounded-lg px-2 py-1 text-xs font-medium transition ${
                    isSelected
                      ? 'bg-slate-800 text-white'
                      : isMuted
                        ? 'text-slate-400 opacity-55 hover:opacity-100'
                        : 'text-slate-300 hover:bg-slate-900 hover:text-white'
                  }`}
                >
                  <span
                    className="h-2 w-2 shrink-0 rounded-full"
                    style={{ backgroundColor: hex }}
                    aria-hidden
                  />
                  <span>{cat.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}

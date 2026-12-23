import Link from 'next/link';

export type WardNavSection = 'cases' | 'spots' | 'ask';

export function WardNav({
  active,
  ariaLabel,
  labels,
}: {
  active: WardNavSection;
  ariaLabel: string;
  labels: Record<WardNavSection, string>;
}) {
  const items: Array<{ key: WardNavSection; href: string }> = [
    { key: 'cases', href: '/ward-officer' },
    { key: 'spots', href: '/ward-officer/spots' },
    { key: 'ask', href: '/ward-officer/ask' },
  ];
  return (
    <nav aria-label={ariaLabel} className="mt-3 flex flex-wrap gap-2 border-b border-slate-200 pb-3">
      {items.map((item) => (
        <Link
          key={item.key}
          href={item.href}
          prefetch={false}
          aria-current={active === item.key ? 'page' : undefined}
          className="rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium aria-[current=page]:border-slate-900 aria-[current=page]:bg-slate-900 aria-[current=page]:text-white"
        >
          {labels[item.key]}
        </Link>
      ))}
    </nav>
  );
}

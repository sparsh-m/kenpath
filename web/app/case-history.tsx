import type { HistoryItem } from '@/lib/history';

export function CaseHistory({ items, heading }: { items: HistoryItem[]; heading: string }) {
  if (items.length === 0) return null;
  return (
    <section className="border-t border-slate-200 pt-3">
      <h3 className="text-sm font-semibold text-slate-700">{heading}</h3>
      <ol className="mt-2 space-y-2 border-l-2 border-slate-200 pl-3 text-sm">
        {items.map((item) => (
          <li key={item.id}>
            <p className="font-medium">
              {item.actionLabel} <span className="font-normal text-slate-500">· {item.actor} · {item.at}</span>
            </p>
            {item.details.length > 0 && <p className="text-slate-600">{item.details.join(' · ')}</p>}
          </li>
        ))}
      </ol>
    </section>
  );
}

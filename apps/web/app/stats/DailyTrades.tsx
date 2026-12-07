// Trades per UTC day since launch: one series, thin mint bars on one axis, hover / focus tooltip per bar (pure CSS,
// no client JS; keyboard and screen-reader users get the table), direct labels on the busiest and the latest day only, and a table view for screen readers / exact numbers.
import { usd } from "@/lib/format";
import type { DayStat } from "@/lib/stats";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const dayLabel = (day: number) => {
  const d = new Date(day * 1000);
  return `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}`;
};
const plural = (x: number, w: string) => `${x.toLocaleString("en-US")} ${w}${x === 1 ? "" : "s"}`;

export function DailyTrades({ days }: { days: DayStat[] }) {
  const max = Math.max(1, ...days.map((d) => d.trades));
  const busiest = days.reduce((b, d, i) => (d.trades > days[b].trades ? i : b), 0);
  const last = days.length - 1;
  // Few days: label each; many: every n-th so labels never collide.
  const every = Math.max(1, Math.ceil(days.length / 10));

  return (
    <section id="daily" className="card scroll-mt-24 p-5" aria-labelledby="daily-title" data-testid="stats-daily">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="daily-title" className="label-mono">
          Trades per day (UTC)
        </h2>
        <span className="hidden font-mono text-[11px] text-zinc-500 sm:inline">Hover a bar for traders and volume</span>
      </div>

      <div
        className="relative mt-6 h-44"
        role="img"
        aria-label={`Trades per day: ${days.map((d) => `${dayLabel(d.day)} ${d.trades}`).join(", ")}. Exact numbers in the table below.`}
      >
        {/* single recessive gridline at the max */}
        <div className="absolute inset-x-0 top-0 border-t border-dashed border-line" />
        <span className="num absolute -top-2.5 right-0 bg-surface pl-2 font-mono text-[11px] text-zinc-500">{max}</span>
        <div className="absolute inset-0 flex items-end gap-2 border-b border-line-strong">
          {days.map((d, i) => {
            const h = (d.trades / max) * 100;
            const label = i === busiest || i === last;
            return (
              <div key={d.day} className="group relative flex h-full min-w-0 flex-1 items-end justify-center">
                <div
                  className="w-full max-w-14 rounded-t bg-mint-mark transition-opacity group-hover:opacity-80"
                  style={{ height: d.trades ? `max(${h}%, 2px)` : 0 }}
                />
                {label && d.trades > 0 && (
                  <span className="num pointer-events-none absolute font-mono text-xs text-zinc-200" style={{ bottom: `calc(${h}% + 4px)` }}>
                    {d.trades}
                  </span>
                )}
                <div className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-2 hidden w-max -translate-x-1/2 rounded-lg border border-line-strong bg-surface-2 px-3 py-2 text-xs text-zinc-300 shadow-lg group-hover:block">
                  <div className="font-mono text-zinc-500">{dayLabel(d.day)}</div>
                  <div className="num mt-0.5 font-semibold text-zinc-100">{plural(d.trades, "trade")}</div>
                  <div className="num">{plural(d.traders, "trader")}</div>
                  <div className="num">{usd(d.volumeUsdc)} traded</div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
      <div className="mt-2 flex gap-2" aria-hidden>
        {days.map((d, i) => (
          <div key={d.day} className="min-w-0 flex-1 text-center font-mono text-[11px] text-zinc-500">
            {i % every === 0 || i === last ? dayLabel(d.day) : ""}
          </div>
        ))}
      </div>

      <details className="mt-4 text-sm text-zinc-400">
        <summary className="inline-flex min-h-11 cursor-pointer items-center text-xs font-medium text-brand-400 hover:underline sm:min-h-0">Show as table</summary>
        <table className="num mt-3 w-full text-sm">
          <thead>
            <tr className="label-mono border-b border-line text-left">
              <th className="py-2 font-medium">Day (UTC)</th>
              <th className="py-2 text-right font-medium">Trades</th>
              <th className="py-2 text-right font-medium">Traders</th>
              <th className="py-2 text-right font-medium">Volume</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {days.map((d) => (
              <tr key={d.day}>
                <td className="py-2 font-mono text-xs">{dayLabel(d.day)}</td>
                <td className="py-2 text-right text-zinc-200">{d.trades}</td>
                <td className="py-2 text-right">{d.traders}</td>
                <td className="py-2 text-right">{usd(d.volumeUsdc)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </section>
  );
}

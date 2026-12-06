import Link from "next/link";
import type { MarketView } from "@/lib/data";
import { compactUsd, inWords, plainQuestion, prob, technicalTitle } from "@/lib/format";
import { LocalTime } from "./LocalTime";

export function MarketList({ markets, now }: { markets: MarketView[]; now: number }) {
  if (!markets.length)
    return (
      <div className="card px-4 py-10 text-center text-sm text-zinc-500">
        No open market matches this filter. New markets are listed ahead of time: 24-hour ones a day before, 6-hour ones 6 hours before.
      </div>
    );
  return (
    <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {markets.map((m) => (
        <li key={m.spec.id} className="min-w-0">
          <MarketCard m={m} now={now} />
        </li>
      ))}
    </ul>
  );
}

function MarketCard({ m, now }: { m: MarketView; now: number }) {
  const s = m.spec;
  const open = m.status === "open";
  const href = `/market/${s.id}`;
  const yes = Math.round(m.yesPrice * 100);
  return (
    <div className="card flex h-full flex-col p-4 transition-shadow hover:shadow-md" data-testid="market-card">
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="font-semibold text-zinc-700 dark:text-zinc-300">
          {s.asset} · {m.windowHours}-hour average
        </span>
        {open ? (
          <span className="rounded-md bg-brand-50 px-1.5 py-0.5 font-medium text-brand-700 dark:bg-brand-500/15 dark:text-brand-400">
            closes in {inWords(m.tradingEndsAt - now)}
          </span>
        ) : m.status === "closed" ? (
          <span className="rounded-md bg-amber-50 px-1.5 py-0.5 font-medium text-amber-800 dark:bg-amber-500/15 dark:text-amber-300">
            {now < s.windowEnd ? `result in ${inWords(s.windowEnd - now)}` : "result coming"}
          </span>
        ) : null}
      </div>
      <Link href={href} className="mt-2 font-semibold leading-snug hover:underline" title={technicalTitle(s)}>
        {plainQuestion(s)}
      </Link>
      <div className="mt-1 text-xs text-zinc-500">
        <LocalTime ts={s.windowStart} /> → <LocalTime ts={s.windowEnd} />
      </div>

      <div className="mt-auto pt-4">
        {open ? (
          <div className="grid grid-cols-2 gap-2">
            <Link
              href={`${href}?side=YES#trade`}
              className="rounded-lg bg-emerald-50 px-3 py-2 text-emerald-800 hover:bg-emerald-100 dark:bg-emerald-500/10 dark:text-emerald-300 dark:hover:bg-emerald-500/20"
            >
              <div className="text-[11px] font-semibold uppercase tracking-wide">Yes</div>
              <div className="num text-2xl font-bold">{yes}%</div>
            </Link>
            <Link
              href={`${href}?side=NO#trade`}
              className="rounded-lg bg-rose-50 px-3 py-2 text-rose-800 hover:bg-rose-100 dark:bg-rose-500/10 dark:text-rose-300 dark:hover:bg-rose-500/20"
            >
              <div className="text-[11px] font-semibold uppercase tracking-wide">No</div>
              <div className="num text-2xl font-bold">{100 - yes}%</div>
            </Link>
          </div>
        ) : (
          <Link href={href} className="block">
            <div className="flex justify-between text-sm font-semibold">
              <span className="text-emerald-700 dark:text-emerald-400">YES {prob(m.yesPrice)}</span>
              <span className="text-rose-700 dark:text-rose-400">NO {prob(1 - m.yesPrice)}</span>
            </div>
            <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-rose-200 dark:bg-rose-500/30">
              <div className="h-full rounded-full bg-emerald-500" style={{ width: `${m.yesPrice * 100}%` }} />
            </div>
            <div className="mt-1 text-[11px] text-zinc-500">last prices · trading closed · see who&apos;s winning →</div>
          </Link>
        )}
        <div className="num mt-2 text-[11px] text-zinc-500">
          {compactUsd(m.volumeUsdc)} traded{m.trades > 0 && ` · ${m.trades} trade${m.trades === 1 ? "" : "s"}`} · % = the crowd&apos;s odds
        </div>
      </div>
    </div>
  );
}

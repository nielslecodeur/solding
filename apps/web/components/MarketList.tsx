import Link from "next/link";
import type { MarketView } from "@/lib/data";
import { compactUsd, duration, marketTitle, prob, utc } from "@/lib/format";
import { Badge, VenueTag } from "./ui";

export function MarketList({ markets, now }: { markets: MarketView[]; now: number }) {
  if (!markets.length)
    return <div className="card px-4 py-10 text-center text-sm text-zinc-500">No open market matches this filter.</div>;
  return (
    <ul className="card divide-y divide-zinc-100 dark:divide-zinc-800/70">
      {markets.map((m) => (
        <li key={m.spec.id}>
          <MarketRow m={m} now={now} />
        </li>
      ))}
    </ul>
  );
}

function MarketRow({ m, now }: { m: MarketView; now: number }) {
  const s = m.spec;
  const upcoming = s.windowStart > now;
  return (
    <Link href={`/market/${s.id}`} className="flex items-center gap-4 px-4 py-3 transition-colors hover:bg-zinc-50 dark:hover:bg-zinc-800/40">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <VenueTag venue={s.venue} />
          <Badge>{m.windowHours}h TWAP</Badge>
          {upcoming && <Badge tone="brand">starts in {duration(s.windowStart - now)}</Badge>}
        </div>
        <div className="mt-1 truncate font-medium">{marketTitle(s)}</div>
        <div className="num mt-0.5 text-xs text-zinc-500">
          {utc(s.windowStart, false)} → {utc(s.windowEnd)} · {compactUsd(m.volumeUsdc)} vol
        </div>
      </div>
      <div className="hidden w-28 text-right text-xs text-zinc-500 sm:block">
        <div className="num text-sm font-medium text-zinc-900 dark:text-zinc-100">{duration(s.windowEnd - now)}</div>
        left
      </div>
      <div className="w-20 text-right">
        <div className="num text-xl font-semibold">{prob(m.yesPrice)}</div>
        <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-rose-200 dark:bg-rose-500/30">
          <div className="h-full rounded-full bg-emerald-500" style={{ width: `${m.yesPrice * 100}%` }} />
        </div>
        <div className="mt-0.5 text-[11px] text-zinc-500">YES</div>
      </div>
    </Link>
  );
}

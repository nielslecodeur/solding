import Link from "next/link";
import type { MarketView } from "@/lib/data";
import { compactUsd, inWords, plainShort, prob, SIDE_HEDGE, technicalTitle, tickerTag, tickerTitle } from "@/lib/format";
import { LocalTime } from "./LocalTime";

export function MarketList({ markets, now }: { markets: MarketView[]; now: number }) {
  if (!markets.length)
    return (
      <div className="rounded-2xl border border-dashed border-line-strong px-6 py-12 text-center text-sm leading-relaxed text-zinc-400">
        No open market matches this filter. New windows are listed ahead of time: 24h ones a day before, 6h ones 6 hours before.
      </div>
    );
  return (
    <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {markets.map((m) => (
        <li key={m.spec.id} className="min-w-0">
          <MarketCard m={m} now={now} />
        </li>
      ))}
    </ul>
  );
}

const TILE =
  "rounded-xl border px-3.5 py-3 transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-400";

function MarketCard({ m, now }: { m: MarketView; now: number }) {
  const s = m.spec;
  const open = m.status === "open";
  const href = `/market/${s.id}`;
  const yes = Math.round(m.yesPrice * 100);
  return (
    <div
      className="flex h-full flex-col rounded-2xl border border-line bg-surface p-5 transition duration-200 hover:-translate-y-0.5 hover:border-line-strong motion-reduce:transition-none motion-reduce:hover:translate-y-0"
      data-testid="market-card"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="flex min-w-0 items-center gap-1.5 truncate font-mono text-[11px] font-medium uppercase tracking-[0.12em] text-zinc-400" title="Perp · venue whose funding settles it · averaging window">
          <span aria-hidden className="h-1.5 w-1.5 shrink-0 rounded-full bg-orange-500" />
          <span className="truncate">{tickerTag(s)}</span>
        </span>
        {open ? (
          <span className="num inline-flex shrink-0 items-center gap-1.5 rounded-full bg-mint/10 px-2 py-0.5 font-mono text-[11px] font-medium text-mint">
            <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-mint" />
            closes in {inWords(m.tradingEndsAt - now)}
          </span>
        ) : m.status === "closed" ? (
          <span className="num inline-flex shrink-0 items-center gap-1.5 rounded-full bg-brand-500/15 px-2 py-0.5 font-mono text-[11px] font-medium text-brand-400">
            <span aria-hidden className="h-1.5 w-1.5 animate-pulse rounded-full bg-brand-400 motion-reduce:animate-none" />
            {now < s.windowEnd ? `result in ${inWords(s.windowEnd - now)}` : "result coming"}
          </span>
        ) : null}
      </div>
      <Link
        href={href}
        className="mt-3 text-lg font-semibold leading-snug tracking-tight text-white hover:underline hover:decoration-zinc-500 hover:underline-offset-4 focus-visible:outline-2 focus-visible:outline-brand-400"
        title={technicalTitle(s)}
      >
        {tickerTitle(s, false)}
      </Link>
      <p className="mt-1 text-sm leading-snug text-zinc-400">{plainShort(s)}</p>
      <div className="mt-1.5 font-mono text-[11px] text-zinc-500">
        <LocalTime ts={s.windowStart} /> → <LocalTime ts={s.windowEnd} />
      </div>

      <div className="mt-auto pt-5">
        {open ? (
          <div className="grid grid-cols-2 gap-2">
            <Link href={`${href}?side=YES#trade`} className={`${TILE} border-yes/20 bg-yes/[0.07] hover:border-yes/40 hover:bg-yes/15`}>
              <div className="font-mono text-[11px] font-semibold uppercase tracking-[0.12em] text-yes">Yes</div>
              <div className="num mt-0.5 text-3xl font-semibold tracking-tight text-yes">{yes}%</div>
              <div className="mt-1 text-[11px] leading-tight text-zinc-400">{SIDE_HEDGE.yes}</div>
            </Link>
            <Link href={`${href}?side=NO#trade`} className={`${TILE} border-no-mark/25 bg-no-mark/[0.07] hover:border-no-mark/50 hover:bg-no-mark/15`}>
              <div className="font-mono text-[11px] font-semibold uppercase tracking-[0.12em] text-no">No</div>
              <div className="num mt-0.5 text-3xl font-semibold tracking-tight text-no">{100 - yes}%</div>
              <div className="mt-1 text-[11px] leading-tight text-zinc-400">{SIDE_HEDGE.no}</div>
            </Link>
          </div>
        ) : (
          <Link href={href} className="block rounded-lg focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand-400">
            <div className="num flex justify-between font-mono text-sm font-semibold">
              <span className="text-yes">YES {prob(m.yesPrice)}</span>
              <span className="text-no">NO {prob(1 - m.yesPrice)}</span>
            </div>
            {/* Thin segmented bar: YES share | 2px gap | NO share. */}
            <div className="mt-2 flex h-1.5 gap-0.5" aria-hidden>
              {m.yesPrice > 0 && <div className="h-full rounded-full bg-yes-mark" style={{ width: `${m.yesPrice * 100}%` }} />}
              {m.yesPrice < 1 && <div className="h-full flex-1 rounded-full bg-no-mark" />}
            </div>
            <div className="mt-2 text-[11px] text-zinc-500">last prices · window running · see the live average →</div>
          </Link>
        )}
        <div className="num mt-3 border-t border-line pt-3 font-mono text-[11px] text-zinc-500">
          {compactUsd(m.volumeUsdc)} traded{m.trades > 0 && ` · ${m.trades} trade${m.trades === 1 ? "" : "s"}`} · % = ¢ per $1 payout (the odds)
        </div>
      </div>
    </div>
  );
}

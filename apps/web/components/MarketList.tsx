import Link from "next/link";
import { data, type MarketView } from "@/lib/data";
import { compactUsd, inWords, plainShort, SIDE_HEDGE, strikePct, technicalTitle, tickerTag, tickerTitle } from "@/lib/format";
import { LocalTime } from "./LocalTime";

/** Running window: mean of the settled hourly prints so far (null = none yet) and how many hours it covers. */
export interface RunningAvg {
  avg: number | null;
  hours: number;
}

/** Same average the market page shows (settled prints with ts in [windowStart, windowEnd)). Cached reads, never throws. */
export async function runningAvg(m: MarketView, now: number): Promise<RunningAvg> {
  const s = m.spec;
  const series = await data.getFundingSeries(s.venue, s.asset, s.windowStart, Math.min(s.windowEnd, now)).catch(() => []);
  const prints = series.filter((p) => p.kind === "settled" && p.ts >= s.windowStart && p.ts < s.windowEnd);
  return { avg: prints.length ? prints.reduce((a, p) => a + p.apr, 0) / prints.length : null, hours: prints.length };
}

/** "YES" when the average so far is strictly above the strike (the settlement rule), else "NO". */
export const aheadSide = (avg: number, strikeApr: number): "YES" | "NO" => (avg > strikeApr ? "YES" : "NO");
/** "live avg 10.93% vs 10%". Close calls get 4 decimals; an average sitting exactly on the line says so (NO wins ties). */
export function avgVsStrike(avg: number, strikeApr: number): string {
  if (Math.abs(avg - strikeApr) < 1e-9) return `live avg exactly at the ${strikePct(strikeApr)} line (YES needs above)`;
  const digits = (avg * 100).toFixed(2) === (strikeApr * 100).toFixed(2) ? 4 : 2;
  return `live avg ${(avg * 100).toFixed(digits)}% vs ${strikePct(strikeApr)}`;
}

export async function MarketList({ markets, now }: { markets: MarketView[]; now: number }) {
  if (!markets.length)
    return (
      <div className="rounded-2xl border border-dashed border-line-strong px-6 py-12 text-center text-sm leading-relaxed text-zinc-400">
        No open market matches this filter. New windows are listed ahead of time: 24h ones a day before, 6h ones 6 hours before.
      </div>
    );
  // Trading closed: the pm-AMM price is frozen (often still 50/50), so cards show who leads on the live average instead.
  const running = new Map(
    await Promise.all(markets.filter((m) => m.status === "closed").map(async (m) => [m.spec.id, await runningAvg(m, now)] as const)),
  );
  return (
    <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {markets.map((m) => (
        <li key={m.spec.id} className="min-w-0">
          <MarketCard m={m} now={now} run={running.get(m.spec.id)} />
        </li>
      ))}
    </ul>
  );
}

const TILE =
  "rounded-xl border px-3.5 py-3 transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-400";

function MarketCard({ m, now, run }: { m: MarketView; now: number; run?: RunningAvg }) {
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
          <Link href={href} className="block rounded-lg focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand-400" data-testid="running-lead">
            <div className="font-mono text-[11px] font-medium uppercase tracking-[0.12em] text-zinc-500">Trading closed · ahead so far</div>
            {run?.avg != null ? (
              <div className="num mt-1 flex items-baseline justify-between gap-2">
                <span className={`text-lg font-semibold tracking-tight ${aheadSide(run.avg, s.strikeApr) === "YES" ? "text-yes" : "text-no"}`}>
                  {aheadSide(run.avg, s.strikeApr)} ahead
                </span>
                <span className="text-right font-mono text-xs text-zinc-300">{avgVsStrike(run.avg, s.strikeApr)}</span>
              </div>
            ) : (
              <div className="mt-1 text-sm text-zinc-300">Waiting for the first hourly funding print.</div>
            )}
            <div className="num mt-2 text-[11px] text-zinc-500">
              {run ? `${run.hours} of ${m.windowHours} hours counted · ` : ""}see the live average →
            </div>
          </Link>
        )}
        <div className="num mt-3 border-t border-line pt-3 font-mono text-[11px] text-zinc-500">
          {compactUsd(m.volumeUsdc)} traded{m.trades > 0 && ` · ${m.trades} trade${m.trades === 1 ? "" : "s"}`}
          {open && " · % = ¢ per $1 payout (the odds)"}
        </div>
      </div>
    </div>
  );
}

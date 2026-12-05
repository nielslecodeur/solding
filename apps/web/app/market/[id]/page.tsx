import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { data, DATA_IS_MOCK } from "@/lib/data";
import { RESOLUTION_RULE_URL, VENUE_LABEL, explorerAddress, explorerTx, PM_AMM_PROGRAM_ID } from "@/lib/constants";
import { compactUsd, duration, marketTitle, pct, prob, shortHash, utc } from "@/lib/format";
import { FundingChart } from "@/components/FundingChart";
import { TradePanel } from "@/components/TradePanel";
import { Badge, MockNote, Stat, VenueTag } from "@/components/ui";

export const dynamic = "force-dynamic";

type Params = Promise<{ id: string }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const m = await data.getMarket((await params).id);
  return { title: m ? marketTitle(m.spec) : "Market not found" };
}

export default async function MarketPage({ params, searchParams }: { params: Params; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { id } = await params;
  const sp = await searchParams;
  const m = await data.getMarket(decodeURIComponent(id));
  if (!m) notFound();
  const s = m.spec;
  const now = Math.floor(Date.now() / 1000);
  const lookback = (m.windowHours >= 24 ? 48 : 24) * 3600;
  const series = await data.getFundingSeries(s.venue, s.asset, s.windowStart - lookback, Math.min(s.windowEnd, now + 3600));
  const inWindow = series.filter((p) => p.kind === "settled" && p.ts >= s.windowStart && p.ts < s.windowEnd);
  const runningTwap = inWindow.length ? inWindow.reduce((a, p) => a + p.apr, 0) / inWindow.length : null;
  const current = series.find((p) => p.kind === "predicted") ?? null;
  const r = m.resolution;
  const twap = r ? r.twapApr : runningTwap;
  const started = now >= s.windowStart;
  const strikeLabel = pct(s.strikeApr, 0) + " APR";

  return (
    <div className="space-y-6">
      <div>
        <Link href="/#markets" className="text-sm text-zinc-500 hover:text-zinc-900 dark:hover:text-white">
          ← All markets
        </Link>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <VenueTag venue={s.venue} />
          <Badge>{s.asset}</Badge>
          <Badge>{m.windowHours}h TWAP</Badge>
          {m.status === "open" ? (
            started ? <Badge tone="brand">live window</Badge> : <Badge tone="brand">starts in {duration(s.windowStart - now)}</Badge>
          ) : (
            <Badge tone={r?.outcome === "YES" ? "green" : r?.outcome === "NO" ? "red" : "amber"}>resolved {r?.outcome}</Badge>
          )}
          {DATA_IS_MOCK && <MockNote>mock data</MockNote>}
        </div>
        <h1 className="mt-2 text-2xl font-bold tracking-tight sm:text-3xl">{marketTitle(s)}</h1>
        <p className="mt-1 text-zinc-600 dark:text-zinc-400">{s.question}</p>
        {m.status === "open" && (
          <a href="#trade" className="mt-3 inline-block rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white lg:hidden">
            Buy YES / NO ↓
          </a>
        )}
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0 space-y-6">
          <div className="card grid grid-cols-2 gap-4 p-5 sm:grid-cols-4">
            <Stat
              label={m.status === "open" ? "Implied YES" : "Outcome"}
              value={
                m.status === "open" ? (
                  <span className="text-emerald-600 dark:text-emerald-400">{prob(m.yesPrice)}</span>
                ) : (
                  r?.outcome
                )
              }
              sub={m.status === "open" ? `NO ${prob(1 - m.yesPrice)}` : r && `at ${utc(r.resolvedAt)}`}
            />
            <Stat label="Strike" value={strikeLabel} sub="TWAP must be strictly above" />
            <Stat
              label={r ? "Final TWAP" : "TWAP so far"}
              value={twap === null ? "—" : pct(twap, 2)}
              sub={r ? `${r.sampleCount} hourly samples` : started ? `${inWindow.length}/${m.windowHours} hours settled` : "window not started"}
            />
            <Stat
              label={m.status === "open" ? "Time left" : "Volume"}
              value={m.status === "open" ? duration(s.windowEnd - now) : compactUsd(m.volumeUsdc)}
              sub={m.status === "open" ? `${compactUsd(m.volumeUsdc)} volume` : `liquidity ${compactUsd(m.liquidityUsdc)}`}
            />
          </div>

          <div className="card p-4 sm:p-5">
            <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="font-semibold">
                {s.asset} funding on {VENUE_LABEL[s.venue]}, hourly, annualized
              </h2>
              {current && <span className="num text-sm text-zinc-500">now {pct(current.apr, 2)}</span>}
            </div>
            <FundingChart
              points={series.map((p) => ({ ts: p.ts, apr: p.apr, kind: p.kind }))}
              strikeApr={s.strikeApr}
              windowStart={s.windowStart}
              windowEnd={s.windowEnd}
              now={now}
              twapApr={twap}
              twapLabel={r ? "TWAP" : "TWAP so far"}
            />
            <p className="mt-2 text-xs text-zinc-500">
              Shaded: resolution window {utc(s.windowStart, false)} → {utc(s.windowEnd)}. Dashed: strike. Green: average of the
              settled hourly prints inside the window.
            </p>
          </div>

          <div className="card p-5">
            <h2 className="font-semibold">How this market resolves</h2>
            <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-zinc-600 dark:text-zinc-400">
              <li>
                Source: {VENUE_LABEL[s.venue]} {series[0]?.market ?? s.asset} published hourly funding, normalized to an hourly
                rate, annualized × 8,760.
              </li>
              <li>
                TWAP = average of the settled hourly prints with timestamp in [{utc(s.windowStart, false)}, {utc(s.windowEnd)}).
              </li>
              <li>
                <b>YES</b> if TWAP &gt; {strikeLabel}, otherwise <b>NO</b>. Too many missing prints (under 75% coverage) →{" "}
                <b>INVALID</b>, both sides refunded at 0.50.
              </li>
              <li>
                The keeper resolves the pm-AMM market after the last print settles and writes sha256(samples) in a memo of the
                resolution transaction. Anyone can re-download the samples and check the hash.
              </li>
            </ul>
            <div className="mt-3 flex flex-wrap gap-4 text-sm">
              <a href={RESOLUTION_RULE_URL} target="_blank" rel="noreferrer" className="font-medium text-brand-600 hover:underline dark:text-brand-400">
                Full resolution rule →
              </a>
              {r ? (
                <Link href={`/proofs#${s.id}`} className="font-medium text-brand-600 hover:underline dark:text-brand-400">
                  Proof of resolution →
                </Link>
              ) : (
                <span className="text-zinc-500">Proof published at resolution.</span>
              )}
            </div>
          </div>

          {r && (
            <div className="card num p-5 text-sm">
              <h2 className="font-semibold">Resolution proof</h2>
              <dl className="mt-2 grid grid-cols-[120px_1fr] gap-y-1.5">
                <dt className="text-zinc-500">TWAP</dt>
                <dd>
                  {pct(r.twapApr, 3)} vs strike {strikeLabel} → <b>{r.outcome}</b>
                </dd>
                <dt className="text-zinc-500">Samples</dt>
                <dd>
                  {r.sampleCount} ·{" "}
                  <a href={`/api/proof/${s.id}`} className="text-brand-600 hover:underline dark:text-brand-400">
                    download JSON
                  </a>
                </dd>
                <dt className="text-zinc-500">sha256</dt>
                <dd className="break-all font-mono text-xs">{r.samplesSha256}</dd>
                <dt className="text-zinc-500">Resolution tx</dt>
                <dd className="font-mono text-xs">
                  {r.mock ? (
                    <span>
                      {shortHash(r.txSignature, 10)} <MockNote>mock</MockNote>
                    </span>
                  ) : (
                    <a href={explorerTx(r.txSignature)} target="_blank" rel="noreferrer" className="text-brand-600 hover:underline">
                      {shortHash(r.txSignature, 10)}
                    </a>
                  )}
                </dd>
              </dl>
            </div>
          )}
        </div>

        <aside id="trade" className="scroll-mt-24 space-y-4 lg:sticky lg:top-20 lg:self-start">
          <TradePanel
            marketId={s.id}
            yesPrice={m.yesPrice}
            liquidityUsdc={m.liquidityUsdc}
            strikeLabel={strikeLabel}
            resolvedOutcome={r?.outcome ?? null}
            initialSide={sp.side === "NO" ? "NO" : sp.side === "YES" ? "YES" : undefined}
            initialAmount={typeof sp.amount === "string" ? Number(sp.amount) : undefined}
          />
          <div className="card p-4 text-xs text-zinc-500">
            <div>
              Market account:{" "}
              {m.pmAmmAddress ? (
                <a href={explorerAddress(m.pmAmmAddress)} className="font-mono text-brand-600 hover:underline" target="_blank" rel="noreferrer">
                  {shortHash(m.pmAmmAddress, 4)}
                </a>
              ) : (
                <span>not deployed yet (mock)</span>
              )}
            </div>
            <div className="mt-1">
              pm-AMM program:{" "}
              <a href={explorerAddress(PM_AMM_PROGRAM_ID)} className="font-mono text-brand-600 hover:underline" target="_blank" rel="noreferrer">
                {shortHash(PM_AMM_PROGRAM_ID, 4)}
              </a>
            </div>
            <div className="mt-1 break-all font-mono text-[11px]">id: {s.id}</div>
          </div>
        </aside>
      </div>
    </div>
  );
}

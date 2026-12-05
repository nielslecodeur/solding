import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { data, DATA_IS_MOCK } from "@/lib/data";
import { RESOLUTION_RULE_URL, VENUE_LABEL, explorerAddress, explorerTx, PM_AMM_PROGRAM_ID, SPARK_APP_URL } from "@/lib/constants";
import { compactUsd, duration, marketTitle, pct, prob, shortHash, strikePct, utc } from "@/lib/format";
import { FundingChart } from "@/components/FundingChart";
import { TradePanel } from "@/components/TradePanel";
import { Badge, MockNote, Stat, VenueTag } from "@/components/ui";

export const dynamic = "force-dynamic";

type Params = Promise<{ id: string }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const m = await data.getMarket(decodeURIComponent((await params).id)).catch(() => null);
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
  const series = await data.getFundingSeries(s.venue, s.asset, s.windowStart - lookback, Math.min(s.windowEnd, now + 3600)).catch(() => []);
  const inWindow = series.filter((p) => p.kind === "settled" && p.ts >= s.windowStart && p.ts < s.windowEnd);
  const runningTwap = inWindow.length ? inWindow.reduce((a, p) => a + p.apr, 0) / inWindow.length : null;
  const current = series.find((p) => p.kind === "predicted") ?? null;
  const r = m.resolution;
  const twap = r ? r.twapApr : runningTwap;
  const started = now >= s.windowStart;
  const strikeLabel = strikePct(s.strikeApr) + " APR";
  const minSamples = Math.ceil(0.8 * m.windowHours);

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
            <Badge tone="brand">trading closes in {duration(m.tradingEndsAt - now)}</Badge>
          ) : m.status === "closed" ? (
            <Badge tone="amber">{now < s.windowEnd ? `window running · ends in ${duration(s.windowEnd - now)}` : "awaiting resolution"}</Badge>
          ) : (
            <Badge tone={r?.outcome === "YES" ? "green" : "red"}>resolved {r?.outcome}</Badge>
          )}
          {DATA_IS_MOCK && <MockNote>mock data</MockNote>}
        </div>
        <h1 className="mt-2 text-2xl font-bold tracking-tight sm:text-3xl">{marketTitle(s)}</h1>
        <p className="mt-1 text-zinc-600 dark:text-zinc-400">
          Will {s.asset}-PERP funding on {VENUE_LABEL[s.venue]}, averaged over {utc(s.windowStart, false)} → {utc(s.windowEnd)}, be strictly
          above {strikeLabel}?
        </p>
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
              label={m.status === "resolved" ? "Outcome" : "Implied YES"}
              value={m.status === "resolved" ? r?.outcome : <span className="text-emerald-600 dark:text-emerald-400">{prob(m.yesPrice)}</span>}
              sub={m.status === "resolved" ? r?.resolvedAt && `at ${utc(r.resolvedAt)}` : m.status === "closed" ? "last price (trading closed)" : `NO ${prob(1 - m.yesPrice)}`}
            />
            <Stat label="Strike" value={strikeLabel} sub="TWAP must be strictly above" />
            <Stat
              label={r ? "Final TWAP" : "TWAP so far"}
              value={twap === null ? "—" : pct(twap, 3)}
              sub={r ? `${r.sampleCount}/${m.windowHours} hourly samples` : started ? `${inWindow.length}/${m.windowHours} hours settled` : "window not started"}
            />
            <Stat
              label={m.status === "open" ? "Trading closes" : "Volume"}
              value={m.status === "open" ? duration(m.tradingEndsAt - now) : compactUsd(m.volumeUsdc)}
              sub={
                m.status === "open"
                  ? `${compactUsd(m.volumeUsdc)} vol · ${m.trades} trade${m.trades === 1 ? "" : "s"}`
                  : `${m.trades} trade${m.trades === 1 ? "" : "s"} · liquidity ${compactUsd(m.liquidityUsdc)}`
              }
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
              Shaded: averaging window {utc(s.windowStart, false)} → {utc(s.windowEnd)}. Dashed: strike. Green: average of the settled
              hourly prints inside the window. Source: {VENUE_LABEL[s.venue]} public funding history, refreshed every few minutes.
            </p>
          </div>

          <div className="card p-5">
            <h2 className="font-semibold">How this market resolves</h2>
            <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-zinc-600 dark:text-zinc-400">
              <li>
                Source: {VENUE_LABEL[s.venue]}&apos;s settled hourly funding for {s.asset} (public history API), as an hourly rate × 8,760.
                Predicted rates never count.
              </li>
              <li>
                TWAP = mean of the settled hourly prints with timestamp in [{utc(s.windowStart, false)}, {utc(s.windowEnd)}), rounded to 6
                decimals.
              </li>
              <li>
                <b>YES</b> if TWAP &gt; {strikeLabel} (strictly), otherwise <b>NO</b>. If fewer than 80% of the hourly prints are available
                (under {minSamples} of {m.windowHours}), the market resolves <b>NO</b>: the pm-AMM has no void outcome.
              </li>
              <li>
                Trading closes when the window opens ({utc(s.windowStart)}), so nobody trades on a partly known average. The keeper
                resolves at least 5 min after the window ends and writes sha256(samples) in a memo of the resolution transaction.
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
            <div className="card num p-5 text-sm" data-testid="resolution-proof">
              <h2 className="font-semibold">Resolution proof</h2>
              <dl className="mt-2 grid grid-cols-[140px_1fr] gap-y-1.5">
                <dt className="text-zinc-500">TWAP</dt>
                <dd>
                  {pct(r.twapApr, 4)} vs strike {strikeLabel} → <b>{r.outcome}</b>
                  {r.insufficientData && <span className="ml-2 text-amber-600">(coverage under 80%: NO by rule)</span>}
                </dd>
                <dt className="text-zinc-500">Samples</dt>
                <dd>
                  {r.sampleCount}/{m.windowHours}
                  {r.coverage !== null && ` (coverage ${Math.round(r.coverage * 100)}%)`} ·{" "}
                  <a href={`/api/proof/${s.id}`} className="text-brand-600 hover:underline dark:text-brand-400">
                    download the exact bytes
                  </a>
                </dd>
                <dt className="text-zinc-500">sha256 (recomputed)</dt>
                <dd className="break-all font-mono text-xs">
                  {r.samplesSha256}
                  {!r.recomputed && <span className="ml-1 text-amber-600">(venue API unavailable: value from the memo)</span>}
                </dd>
                <dt className="text-zinc-500">sha256 in memo</dt>
                <dd className="break-all font-mono text-xs">
                  {r.memoSha256 ?? "memo not found yet"}{" "}
                  {r.hashMatchesMemo === true && <span className="font-sans font-semibold text-emerald-600">✓ match</span>}
                  {r.hashMatchesMemo === false && <span className="font-sans font-semibold text-rose-600">✗ mismatch</span>}
                </dd>
                <dt className="text-zinc-500">Resolution tx</dt>
                <dd className="font-mono text-xs">
                  {!r.txSignature ? (
                    "—"
                  ) : r.mock ? (
                    <span>
                      {shortHash(r.txSignature, 10)} <MockNote>mock</MockNote>
                    </span>
                  ) : (
                    <a href={explorerTx(r.txSignature)} target="_blank" rel="noreferrer" className="text-brand-600 hover:underline">
                      {shortHash(r.txSignature, 10)} ↗
                    </a>
                  )}
                </dd>
                {r.memo && (
                  <>
                    <dt className="text-zinc-500">Memo</dt>
                    <dd className="break-all font-mono text-[11px] text-zinc-500">{r.memo}</dd>
                  </>
                )}
              </dl>
            </div>
          )}
        </div>

        <aside id="trade" className="scroll-mt-24 space-y-4 lg:sticky lg:top-20 lg:self-start">
          <TradePanel
            marketId={s.id}
            pmAmmAddress={m.pmAmmAddress}
            yesPrice={m.yesPrice}
            liquidityUsdc={m.liquidityUsdc}
            strikeLabel={strikeLabel}
            status={m.status}
            tradingEndsAt={m.tradingEndsAt}
            windowEnd={s.windowEnd}
            resolvedOutcome={r?.outcome ?? null}
            initialSide={sp.side === "NO" ? "NO" : sp.side === "YES" ? "YES" : undefined}
            initialAmount={typeof sp.amount === "string" ? Number(sp.amount) : undefined}
          />
          <div className="card p-4 text-xs text-zinc-500">
            <div>
              Market account:{" "}
              {m.pmAmmAddress ? (
                <a href={explorerAddress(m.pmAmmAddress)} className="font-mono text-brand-600 hover:underline" target="_blank" rel="noreferrer" data-testid="market-account">
                  {shortHash(m.pmAmmAddress, 4)}
                </a>
              ) : (
                <span>not deployed (mock)</span>
              )}
              {m.pmAmmMarketId !== null && (
                <>
                  {" · "}
                  <a href={`${SPARK_APP_URL}/market/${m.pmAmmMarketId}`} className="text-brand-600 hover:underline" target="_blank" rel="noreferrer">
                    open in Spark&apos;s app
                  </a>
                </>
              )}
            </div>
            <div className="mt-1">
              pm-AMM program:{" "}
              <a href={explorerAddress(PM_AMM_PROGRAM_ID)} className="font-mono text-brand-600 hover:underline" target="_blank" rel="noreferrer">
                {shortHash(PM_AMM_PROGRAM_ID, 4)}
              </a>{" "}
              · liquidity {compactUsd(m.liquidityUsdc)} mUSDC
            </div>
            <div className="mt-1 break-all font-mono text-[11px]">id: {s.id}</div>
          </div>
        </aside>
      </div>
    </div>
  );
}

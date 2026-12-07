import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { data, DATA_IS_MOCK } from "@/lib/data";
import { RESOLUTION_RULE_URL, VENUE_LABEL, explorerAddress, explorerTx, PM_AMM_PROGRAM_ID, SPARK_APP_URL } from "@/lib/constants";
import {
  compactUsd,
  fundingLevel,
  inWords,
  isBaseline,
  marketTitle,
  pct,
  plainQuestion,
  plainYesNo,
  prob,
  ruleText,
  shortHash,
  strikeName,
  strikeApr as strikeAprLabel,
  strikePct,
  technicalTitle,
  tickerTitle,
  utc,
} from "@/lib/format";
import { FundingChart } from "@/components/FundingChart";
import { aheadSide, avgVsStrike } from "@/components/MarketList";
import { TradePanel } from "@/components/TradePanel";
import { MockNote, Stat } from "@/components/ui";
import { FundingGauge, LEVEL } from "@/components/FundingGauge";
import { LiveBanner } from "@/components/LiveBanner";
import { LocalTime, YourTime } from "@/components/LocalTime";
import { MarketTicker } from "@/components/phoenix/MarketTicker";
import { LiveFundingGauge } from "@/components/phoenix/LiveFundingGauge";
import { FundingClock } from "@/components/phoenix/FundingClock";
import { getPhoenixMarketFast, phoenixMarketUrl } from "@/lib/phoenix/market";
import { marketDescription, socialMeta } from "@/lib/share";
import { decodeId, loadMarketPreview } from "@/app/api/og/preview";

export const dynamic = "force-dynamic";

type Params = Promise<{ id: string }>;

// Link preview: ticker title + standalone question + live price / time left or the result. Raced against a short
// timeout (loadMarketPreview) so a slow chain read never holds a crawler; the image is ./opengraph-image.tsx.
export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const p = await loadMarketPreview(decodeId((await params).id)).catch(() => null);
  if (!p) return { title: "Market not found", robots: { index: false } };
  const title = marketTitle(p.spec);
  const description = marketDescription(p.spec, p.view, p.now);
  return { title, description, ...socialMeta({ title, description, path: `/market/${encodeURIComponent(p.spec.id)}` }) };
}

export default async function MarketPage({ params, searchParams }: { params: Params; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { id } = await params;
  const sp = await searchParams;
  const m = await data.getMarket(decodeURIComponent(id));
  if (!m) notFound();
  const s = m.spec;
  const now = Math.floor(Date.now() / 1000);
  const lookback = (m.windowHours >= 24 ? 48 : 24) * 3600;
  const isPhoenix = s.venue === "phoenix";
  const [series, phx] = await Promise.all([
    data.getFundingSeries(s.venue, s.asset, s.windowStart - lookback, Math.min(s.windowEnd, now + 3600)).catch(() => []),
    isPhoenix && now < s.windowEnd + 3600 ? getPhoenixMarketFast(s.asset) : Promise.resolve(null),
  ]);
  const inWindow = series.filter((p) => p.kind === "settled" && p.ts >= s.windowStart && p.ts < s.windowEnd);
  const runningTwap = inWindow.length ? inWindow.reduce((a, p) => a + p.apr, 0) / inWindow.length : null;
  const current = series.find((p) => p.kind === "predicted") ?? null;
  const r = m.resolution;
  const twap = r ? r.twapApr : runningTwap;
  const started = now >= s.windowStart;
  const strikeLabel = strikeAprLabel(s.strikeApr);
  const baseline = isBaseline(s.strikeApr);
  const minSamples = Math.ceil(0.8 * m.windowHours);

  const yn = plainYesNo(s);
  const levelName = strikeName(s.strikeApr);
  const big = "text-2xl font-semibold tracking-tight sm:text-4xl";

  const link = "font-medium text-brand-400 underline-offset-4 transition-colors hover:text-white hover:underline";
  const pill = "inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 font-mono text-[11px] font-semibold uppercase tracking-wider";

  const details = (
    <details className="card group p-5 sm:p-6" id="details">
      <summary className="-my-2 min-h-11 cursor-pointer list-none py-2.5 font-semibold text-white sm:my-0 sm:min-h-0 sm:py-0 [&::-webkit-details-marker]:hidden">
        <span className="mr-1 inline-block text-zinc-500 transition-transform group-open:rotate-90">›</span> Details / exact rule
        <span className="ml-2 text-xs font-normal text-zinc-500">how the result is computed and proven</span>
      </summary>
      <div className="mt-5 space-y-6 border-t border-line pt-5">
        <div>
          <div className="label-mono">Exact rule</div>
          <p className="mt-2 text-sm leading-relaxed text-zinc-200" data-testid="exact-rule">
            {ruleText(s)}
          </p>
          <p className="mt-1.5 font-mono text-xs text-zinc-500">{technicalTitle(s)}</p>
        </div>
        <ul className="list-disc space-y-1.5 pl-5 text-sm leading-relaxed text-zinc-400 marker:text-zinc-600">
          <li>
            Source: {VENUE_LABEL[s.venue]}&apos;s settled hourly funding for {s.asset} (public history API), as an hourly rate × 8,760.
            Predicted rates never count.
          </li>
          <li>
            TWAP = mean of the settled hourly prints with timestamp in [{utc(s.windowStart, false)}, {utc(s.windowEnd)}), rounded to 6
            decimals.
          </li>
          <li>
            <b className="text-yes">YES</b> if TWAP &gt; {strikeLabel} (strictly), otherwise <b className="text-no">NO</b>. If fewer than 80% of the hourly
            prints are available (under {minSamples} of {m.windowHours}), the market resolves <b className="text-no">NO</b>: the pm-AMM has no void outcome.
          </li>
          <li>
            Trading closes when the window opens ({utc(s.windowStart)}), so nobody trades on a partly known average. The keeper
            resolves at least 5 min after the window ends and writes sha256(samples) in a memo of the resolution transaction.
          </li>
          <li>Runs on Solana devnet, nothing real at stake. Priced by Spark&apos;s pm-AMM; $ = mUSDC play money.</li>
        </ul>
        <div className="flex flex-wrap gap-4 text-sm">
          <a href={RESOLUTION_RULE_URL} target="_blank" rel="noreferrer" className={link}>
            Full resolution rule →
          </a>
          {r ? (
            <Link href={`/proofs#${s.id}`} className={link}>
              Proof of resolution →
            </Link>
          ) : (
            <span className="text-zinc-500">Proof published at resolution.</span>
          )}
        </div>

        {r && (
          <div className="num text-sm" data-testid="resolution-proof">
            <div className="label-mono">Resolution proof</div>
            <dl className="mt-3 grid grid-cols-[140px_1fr] gap-y-2 text-zinc-200">
              <dt className="text-zinc-500">TWAP</dt>
              <dd>
                <span className="font-mono">{pct(r.twapApr, 4)}</span> vs strike {strikeLabel} →{" "}
                <b className={r.outcome === "YES" ? "text-yes" : "text-no"}>{r.outcome}</b>
                {r.insufficientData && <span className="ml-2 text-amber-300">(coverage under 80%: NO by rule)</span>}
              </dd>
              <dt className="text-zinc-500">Samples</dt>
              <dd>
                {r.sampleCount}/{m.windowHours}
                {r.coverage !== null && ` (coverage ${Math.round(r.coverage * 100)}%)`} ·{" "}
                <a href={`/api/proof/${s.id}`} className={link}>
                  download the exact bytes
                </a>
              </dd>
              <dt className="text-zinc-500">sha256 (recomputed)</dt>
              <dd className="break-all font-mono text-xs">
                {r.samplesSha256}
                {!r.recomputed && <span className="ml-1 text-amber-300">(venue API unavailable: value from the memo)</span>}
              </dd>
              <dt className="text-zinc-500">sha256 in memo</dt>
              <dd className="break-all font-mono text-xs">
                {r.memoSha256 ?? "memo not found yet"}{" "}
                {r.hashMatchesMemo === true && <span className="font-sans font-semibold text-mint">✓ match</span>}
                {r.hashMatchesMemo === false && <span className="font-sans font-semibold text-red-400">✗ mismatch</span>}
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
                  <a href={explorerTx(r.txSignature)} target="_blank" rel="noreferrer" className={link}>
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

        <div className="border-t border-line pt-4 text-xs text-zinc-500">
          <div>
            Market account:{" "}
            {m.pmAmmAddress ? (
              <a href={explorerAddress(m.pmAmmAddress)} className={`font-mono ${link}`} target="_blank" rel="noreferrer" data-testid="market-account">
                {shortHash(m.pmAmmAddress, 4)}
              </a>
            ) : (
              <span>not deployed (mock)</span>
            )}
            {m.pmAmmMarketId !== null && (
              <>
                {" · "}
                <a href={`${SPARK_APP_URL}/market/${m.pmAmmMarketId}`} className={link} target="_blank" rel="noreferrer">
                  open in Spark&apos;s app
                </a>
              </>
            )}
          </div>
          <div className="mt-1.5">
            pm-AMM program:{" "}
            <a href={explorerAddress(PM_AMM_PROGRAM_ID)} className={`font-mono ${link}`} target="_blank" rel="noreferrer">
              {shortHash(PM_AMM_PROGRAM_ID, 4)}
            </a>{" "}
            · liquidity {compactUsd(m.liquidityUsdc)} mUSDC · {m.trades} trade{m.trades === 1 ? "" : "s"}
          </div>
          <div className="mt-1.5 break-all font-mono text-[11px] text-zinc-600">id: {s.id}</div>
        </div>
      </div>
    </details>
  );

  return (
    <div className="space-y-8">
      {isPhoenix && <MarketTicker asset={s.asset} initial={phx} phoenixUrl={phoenixMarketUrl(s.asset)} />}

      <header className="relative">
        {/* dithered purple texture, top right (decorative) */}
        <div
          aria-hidden
          className="dot-grid-purple pointer-events-none absolute -top-8 right-0 hidden h-72 w-1/2 opacity-40 [mask-image:radial-gradient(ellipse_at_top_right,black,transparent_70%)] sm:block"
        />
        <div className="relative">
          <Link href="/#markets" className="label-mono inline-flex items-center gap-1.5 transition-colors hover:text-white">
            ← All markets
          </Link>
          <div className="mt-6 flex flex-wrap items-center gap-x-3 gap-y-2">
            {m.status === "open" ? (
              <span className="pill-live">
                <span className="h-1.5 w-1.5 rounded-full bg-mint motion-safe:animate-pulse" />
                trading open · closes in {inWords(m.tradingEndsAt - now)}
              </span>
            ) : m.status === "closed" ? (
              <span className={`${pill} border border-line-strong text-zinc-300`}>
                <span className="h-1.5 w-1.5 rounded-full bg-amber-400" />
                {now < s.windowEnd ? `trading closed · result in ${inWords(s.windowEnd - now)}` : "result coming"}
              </span>
            ) : (
              <span className={`${pill} ${r?.outcome === "YES" ? "bg-yes/15 text-yes" : "bg-no-mark/15 text-no"}`}>
                result: {r?.outcome === "YES" ? "YES" : "NO"}
              </span>
            )}
            <span className="label-mono text-zinc-300">{s.asset}-PERP</span>
            <span className="text-zinc-700" aria-hidden>
              /
            </span>
            <span className="label-mono">{VENUE_LABEL[s.venue]}</span>
            <span className="text-zinc-700" aria-hidden>
              /
            </span>
            <span className="label-mono">{m.windowHours}h average</span>
            {DATA_IS_MOCK && <MockNote>mock data</MockNote>}
          </div>
          <h1 className="num mt-4 max-w-4xl text-3xl font-semibold leading-[1.1] tracking-tight text-balance text-white sm:text-5xl" data-testid="market-title">
            {tickerTitle(s)}
          </h1>
          <p className="mt-3 max-w-3xl text-lg leading-snug text-zinc-300 sm:text-xl">{plainQuestion(s)}</p>
          <p className="mt-3 max-w-3xl leading-relaxed text-zinc-400">
            Averaged from <LocalTime ts={s.windowStart} className="font-medium text-zinc-100" /> to{" "}
            <LocalTime ts={s.windowEnd} className="font-medium text-zinc-100" />
            <YourTime />. <span className="text-yes">{yn.yes}</span>, <span className="text-no">{yn.no}</span>.{" "}
            <a href="#details" className={`text-sm ${link}`}>
              Exact rule ↓
            </a>
          </p>
          {m.status === "open" && (
            <a
              href="#trade"
              className="mt-5 inline-flex h-11 items-center rounded-xl bg-brand-500 px-5 text-sm font-semibold text-white transition-colors hover:bg-brand-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 lg:hidden"
            >
              Hedge with YES / NO ↓
            </a>
          )}
          {isPhoenix && (
            <p className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[11px] uppercase tracking-[0.12em] text-zinc-500">
              <a href={phoenixMarketUrl(s.asset)} target="_blank" rel="noreferrer" className="text-brand-400 transition-colors hover:text-white">
                Phoenix → open {s.asset}-PERP ↗
              </a>
              <span aria-hidden className="text-zinc-700">
                ·
              </span>
              <span>Data: Phoenix public API</span>
            </p>
          )}
        </div>
      </header>

      <LiveBanner m={m} now={now} runningAvg={runningTwap} hoursSettled={inWindow.length} currentApr={current?.apr ?? null} />

      <FundingClock
        asset={s.asset}
        strikeApr={s.strikeApr}
        windowStart={s.windowStart}
        windowEnd={s.windowEnd}
        prints={series.filter((p) => p.kind === "settled").map((p) => ({ ts: p.ts, apr: p.apr }))}
        initialNow={now}
        live={isPhoenix}
        initial={phx}
        resolution={r ? { twapApr: r.twapApr, outcome: r.insufficientData ? "INVALID" : r.outcome } : null}
      />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="min-w-0 space-y-6">
          {/* stats: 2×2 big numbers, hairline dividers via a 1px gap on the line color */}
          <div className="card grid grid-cols-2 gap-px overflow-hidden bg-line">
            <div className="bg-surface p-5 sm:p-6">
              <Stat
                label={m.status === "resolved" ? "Result" : m.status === "closed" ? "Ahead so far" : "Chance of YES"}
                value={
                  m.status === "resolved" ? (
                    <span className={`${big} ${r?.outcome === "YES" ? "text-yes" : "text-no"}`}>{r?.outcome === "YES" ? "YES" : "NO"}</span>
                  ) : m.status === "closed" ? (
                    // Trading closed: the frozen pm-AMM price isn't a chance any more; the live average says who leads.
                    runningTwap === null ? (
                      <span className={`${big} text-zinc-500`}>—</span>
                    ) : (
                      <span className={`${big} ${aheadSide(runningTwap, s.strikeApr) === "YES" ? "text-yes" : "text-no"}`} data-testid="running-lead">
                        {aheadSide(runningTwap, s.strikeApr)}
                      </span>
                    )
                  ) : (
                    <span className={`${big} text-mint`}>{prob(m.yesPrice)}</span>
                  )
                }
                sub={
                  m.status === "resolved"
                    ? r?.resolvedAt && <LocalTime ts={r.resolvedAt} />
                    : m.status === "closed"
                      ? runningTwap === null
                        ? "trading closed · waiting for the first hourly print"
                        : `trading closed · ${avgVsStrike(runningTwap, s.strikeApr)}`
                      : `the crowd's odds · NO ${prob(1 - m.yesPrice)}`
                }
              />
            </div>
            <div className="bg-surface p-5 sm:p-6">
              <Stat label="Strike" value={<span className={`${big} text-white`}>{strikePct(s.strikeApr)} <span className="text-base font-normal text-zinc-500">APR</span></span>} sub={levelName ?? `the ${m.windowHours}h average must be above it`} />
            </div>
            <div className="bg-surface p-5 sm:p-6">
              <Stat
                label={r ? "Final average" : "Average so far"}
                value={<span className={`${big} text-white`}>{twap === null ? "—" : `${(twap * 100).toFixed(2)}%`}</span>}
                sub={r ? `${r.sampleCount} of ${m.windowHours} hours` : started ? `${inWindow.length} of ${m.windowHours} hours counted` : "starts when trading closes"}
              />
            </div>
            <div className="bg-surface p-5 sm:p-6">
              <Stat
                label={m.status === "open" ? "Trading closes in" : "Traded"}
                value={<span className={`${big} text-white`}>{m.status === "open" ? inWords(m.tradingEndsAt - now) : compactUsd(m.volumeUsdc)}</span>}
                sub={m.status === "open" ? `${compactUsd(m.volumeUsdc)} traded · play money` : "play money (devnet)"}
              />
            </div>
          </div>

          <div className="card p-5 sm:p-6">
            <div className="mb-5 grid gap-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,260px)] sm:items-start">
              <div>
                <h2 className="text-lg font-semibold tracking-tight text-white">{s.asset} funding, hour by hour</h2>
                <p className="mt-1 text-xs leading-relaxed text-zinc-500">
                  Funding = the fee longs pay shorts every hour, shown as a yearly rate. The shaded zone is the {m.windowHours} hours that
                  count.
                </p>
              </div>
              {current &&
                (isPhoenix ? (
                  // Same live value as the ticker strip (shared Phoenix store); server value until the first read.
                  <LiveFundingGauge asset={s.asset} initialApr={current.apr} label="Now" compact />
                ) : (
                  <FundingGauge apr={current.apr} label="Now" compact sub={LEVEL[fundingLevel(current.apr)].line} />
                ))}
            </div>
            <FundingChart
              points={series.map((p) => ({ ts: p.ts, apr: p.apr, kind: p.kind }))}
              strikeApr={s.strikeApr}
              windowStart={s.windowStart}
              windowEnd={s.windowEnd}
              now={now}
              twapApr={twap}
              twapLabel={r ? "average" : "average so far"}
              strikeLabel={baseline ? "baseline" : "line"}
            />
            <p className="mt-3 border-t border-line pt-3 text-xs leading-relaxed text-zinc-500">
              Purple line: funding each hour (dot = this hour&apos;s estimate). Dashed: the line to beat. Green: the average of the hours that
              count so far. Chart times in UTC; hover for details. Data: {VENUE_LABEL[s.venue]} public API (settled funding history).
            </p>
          </div>

          <div className="card p-5 sm:p-6">
            <h2 className="text-lg font-semibold tracking-tight text-white">How you win</h2>
            <ul className="mt-3 space-y-2 text-sm leading-relaxed text-zinc-400">
              <li>
                <b className="text-yes">YES</b> pays if {s.asset}-PERP funding averages above <span className="font-mono text-zinc-200">{strikeLabel}</span>
                {levelName ? ` (${levelName})` : ""} over the {m.windowHours} hours: it hedges longs, who pay that funding. Otherwise <b className="text-no">NO</b> pays: it hedges shorts and carry.
              </li>
              <li>Trading closes when the {m.windowHours} hours start, so nobody trades on a half-known average.</li>
              <li>
                The result is computed automatically from Phoenix&apos;s published numbers, and anyone can check it.{" "}
                <Link href="/learn" className={link}>
                  How it works →
                </Link>
              </li>
              <li className="text-xs text-zinc-500">$ = play money (devnet). Nothing real at stake.</li>
            </ul>
          </div>

          {details}
        </div>

        <aside id="trade" className="scroll-mt-24 space-y-4 lg:sticky lg:top-20 lg:self-start">
          <TradePanel
            marketId={s.id}
            pmAmmAddress={m.pmAmmAddress}
            yesPrice={m.yesPrice}
            liquidityUsdc={m.liquidityUsdc}
            strikeLabel={strikeLabel}
            strikeApr={s.strikeApr}
            status={m.status}
            tradingEndsAt={m.tradingEndsAt}
            windowEnd={s.windowEnd}
            resolvedOutcome={r?.outcome ?? null}
            initialSide={sp.side === "NO" ? "NO" : sp.side === "YES" ? "YES" : undefined}
            initialAmount={typeof sp.amount === "string" ? Number(sp.amount) : undefined}
          />
        </aside>
      </div>
    </div>
  );
}

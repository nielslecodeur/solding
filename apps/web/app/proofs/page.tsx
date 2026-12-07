import type { Metadata } from "next";
import { headers } from "next/headers";
import { SITE_URL, socialMeta } from "@/lib/share";
import Link from "next/link";
import { data, DATA_IS_MOCK } from "@/lib/data";
import { RESOLUTION_RULE_URL, VENUE_LABEL, explorerTx } from "@/lib/constants";
import { pct, shortHash, strikePct, utc } from "@/lib/format";
import { MockNote } from "@/components/ui";
import { SideTag } from "@/components/portfolio/SideTag";
import { CopyButton } from "./CopyButton";

export const dynamic = "force-dynamic";
const DESCRIPTION =
  "Every Solding result is checkable: we publish the exact hourly Phoenix funding prints we averaged, and their fingerprint (sha256) is written on Solana. Check any settlement yourself.";
export const metadata: Metadata = {
  title: "Proofs",
  description: DESCRIPTION,
  ...socialMeta({ title: "Solding proofs of resolution", description: DESCRIPTION, path: "/proofs" }),
};

const FOCUS = "rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400";
const TH = "px-4 py-3 font-medium";
// Phones: each row is a 2-column card (labels via <Label>); sm+: a normal table row.
const TD = "block px-4 py-1 sm:table-cell sm:py-3.5";
const RIGHT = "sm:text-right";

/** Column name shown inside the cell on phones only (the table header is hidden there). */
function Label({ children }: { children: React.ReactNode }) {
  return <span className="label-mono mb-0.5 block sm:hidden">{children}</span>;
}

export default async function ProofsPage() {
  const markets = await data.listMarkets({ status: "resolved" }).catch(() => []);
  // Real origin for the copy-paste command (preview deploys and localhost included), else the canonical site URL.
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host");
  const origin = host ? `${h.get("x-forwarded-proto") ?? (/^(localhost|127\.)/.test(host) ? "http" : "https")}://${host}` : SITE_URL;
  const cmd = `curl -s ${origin}/api/proof/${markets[0]?.spec.id ?? "<market-id>"} | sha256sum`;
  const yes = markets.filter((m) => m.resolution?.outcome === "YES").length;

  return (
    <div className="space-y-6">
      <div className="max-w-3xl">
        <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Proofs of resolution</h1>
        <p className="mt-3 text-lg leading-snug text-zinc-200">
          Every result is checkable: we publish the exact hourly Phoenix funding prints we averaged, and their fingerprint is written on
          Solana.
        </p>
        <p className="mt-3 text-sm leading-relaxed text-zinc-400">
          Each market is settled by our keeper, under a{" "}
          <a href={RESOLUTION_RULE_URL} target="_blank" rel="noreferrer" className={`font-medium text-brand-400 hover:underline ${FOCUS}`}>
            rule published before the first market
          </a>
          . You don&apos;t have to trust it: re-download the prints, recompute the fingerprint, compare.
        </p>
        <dl className="mt-4 space-y-1.5 text-sm leading-relaxed text-zinc-400 [&_dd]:inline [&_dt]:inline [&_dt]:font-medium [&_dt]:text-zinc-200">
          <div>
            <dt>Average (TWAP):</dt> <dd>the plain mean of the hourly funding prints inside the window. YES and NO settle on it.</dd>
          </div>
          <div>
            <dt>Fingerprint (sha256):</dt> <dd>a 64-character code computed from the exact prints. Change one digit and it changes completely.</dd>
          </div>
          <div>
            <dt>Memo:</dt> <dd>a note stored in the Solana transaction that settles the market. Ours holds the outcome, the average and the fingerprint.</dd>
          </div>
          <div>
            <dt>Keeper:</dt>{" "}
            <dd>
              our bot that lists and settles markets. Spark&apos;s pm-AMM has no oracle (no outside data feed), so the keeper reports the
              result and this page lets anyone check it.
            </dd>
          </div>
        </dl>
        <div className="card mt-5 p-5 text-sm">
          <div className="label-mono">Verify one yourself</div>
          <div className="mt-3 flex items-stretch gap-2">
            <code className="block min-w-0 flex-1 overflow-x-auto whitespace-nowrap rounded-lg border border-line bg-surface-2 px-3 py-2.5 font-mono text-xs text-zinc-200" data-testid="proof-curl">
              {cmd}
            </code>
            <CopyButton value={cmd} label="Copy command" />
          </div>
          <p className="mt-3 text-zinc-500">
            This downloads the exact prints of the latest settled market and fingerprints them. This site re-reads them from Phoenix&apos;s
            public API on every request (no stored files), hashes them the same way as the keeper, and compares with the memo{" "}
            <code className="break-all font-mono text-xs text-zinc-300">solding:v1:&lt;id&gt;:&lt;YES|NO&gt;:&lt;average&gt;:&lt;sha256&gt;</code> of the
            settlement transaction.
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 font-mono text-xs uppercase tracking-wider text-zinc-500">
        <span className="num">
          {markets.length} resolved markets · <span className="text-yes">{yes} YES</span> · <span className="text-no">{markets.length - yes} NO</span>
        </span>
        {DATA_IS_MOCK && <MockNote>mock data · signatures are placeholders</MockNote>}
      </div>

      <p className="hidden font-mono text-[11px] text-zinc-500 sm:block lg:hidden" aria-hidden>
        Scroll sideways for the fingerprint and transaction columns →
      </p>
      <div className="card overflow-x-auto">
        <table className="num block w-full text-sm sm:table sm:min-w-[940px]">
          <thead className="hidden sm:table-header-group">
            <tr className="label-mono border-b border-line text-left">
              <th className={TH}>Market</th>
              <th className={TH}>Window (UTC)</th>
              <th className={`${TH} text-right`} title="Time-weighted average of the hourly funding prints">
                Avg (TWAP)
              </th>
              <th className={`${TH} text-right`}>Strike</th>
              <th className={TH}>Outcome</th>
              <th className={`${TH} text-right`}>Samples</th>
              <th className={`${TH} normal-case`}>
                <span className="uppercase">sha256</span> (recomputed)
              </th>
              <th className={TH}>Memo</th>
              <th className={TH}>Resolution tx</th>
            </tr>
          </thead>
          <tbody className="block divide-y divide-line sm:table-row-group">
            {markets.length === 0 && (
              <tr className="block sm:table-row">
                <td colSpan={9} className="block px-4 py-10 text-center text-zinc-500 sm:table-cell">
                  No market resolved yet. The first 6h window resolves 5 min after it ends; proofs appear here automatically.
                </td>
              </tr>
            )}
            {markets.map((m) => {
              const r = m.resolution!;
              const s = m.spec;
              return (
                <tr
                  key={s.id}
                  id={s.id}
                  className="grid scroll-mt-24 grid-cols-2 gap-y-2 py-3 transition-colors hover:bg-surface-2 target:bg-brand-500/10 sm:table-row sm:py-0"
                >
                  <td className={`${TD} order-first sm:order-none`}>
                    <Link href={`/market/${s.id}`} className={`font-medium text-zinc-100 hover:underline ${FOCUS}`}>
                      {s.asset} · {VENUE_LABEL[s.venue]}
                    </Link>
                    <div className="font-mono text-xs text-zinc-500">{m.windowHours}h average</div>
                  </td>
                  <td className={`${TD} order-3 col-span-2 font-mono text-xs text-zinc-400 sm:order-none`}>
                    <Label>Window (UTC)</Label>
                    {utc(s.windowStart, false)}
                    <br className="hidden sm:block" />
                    <span className="sm:hidden"> </span>→ {utc(s.windowEnd, false)}
                  </td>
                  <td className={`${TD} order-1 font-semibold text-zinc-100 sm:order-none ${RIGHT}`}>
                    <Label>Average</Label>
                    {pct(r.twapApr, 3)}
                  </td>
                  <td className={`${TD} order-1 text-right text-zinc-400 sm:order-none`}>
                    <Label>Strike</Label>
                    &gt; {strikePct(s.strikeApr)}
                  </td>
                  <td className={`${TD} order-first whitespace-nowrap text-right sm:order-none sm:text-left`}>
                    <SideTag side={r.outcome} />
                    {r.insufficientData && (
                      <span className="ml-1.5 text-xs text-amber-300" title="Coverage under 80%: resolves NO by rule">
                        low data
                      </span>
                    )}
                  </td>
                  <td className={`${TD} order-4 ${RIGHT} sm:order-none`}>
                    <Label>Samples</Label>
                    <a href={`/api/proof/${s.id}`} className={`inline-flex min-h-11 items-center font-mono text-brand-400 hover:underline sm:min-h-0 ${FOCUS}`} title="Download the samples JSON">
                      {r.sampleCount}/{m.windowHours}
                    </a>
                  </td>
                  <td className={`${TD} order-5 sm:order-none`}>
                    <Label>Fingerprint (sha256)</Label>
                    <span className="flex items-center gap-2">
                      <span className="font-mono text-xs text-zinc-300" title={r.samplesSha256}>
                        {shortHash(r.samplesSha256, 8)}
                      </span>
                      <CopyButton value={r.samplesSha256} label="Copy sha256" />
                    </span>
                  </td>
                  <td className={`${TD} order-4 text-right sm:order-none sm:text-left`}>
                    <Label>Memo</Label>
                    <span className="whitespace-nowrap font-mono text-xs">
                      {r.hashMatchesMemo === true ? (
                        <span className="font-semibold text-mint">✓ match</span>
                      ) : r.hashMatchesMemo === false ? (
                        <span className="font-semibold text-rose-400" title={r.memoSha256 ?? ""}>
                          ✗ mismatch
                        </span>
                      ) : (
                        <span className="text-zinc-500">{r.memoSha256 ? "not recomputed" : "no memo"}</span>
                      )}
                    </span>
                  </td>
                  <td className={`${TD} order-5 font-mono text-xs sm:order-none`}>
                    <Label>Settlement tx</Label>
                    {!r.txSignature ? (
                      <span className="text-zinc-500">—</span>
                    ) : r.mock ? (
                      <span className="text-zinc-500" title={r.txSignature}>
                        {shortHash(r.txSignature, 6)}
                      </span>
                    ) : (
                      <span className="flex items-center gap-2">
                        <a
                          href={explorerTx(r.txSignature)}
                          target="_blank"
                          rel="noreferrer"
                          title={r.txSignature}
                          className={`text-brand-400 hover:underline ${FOCUS}`}
                        >
                          {shortHash(r.txSignature, 6)} ↗
                        </a>
                        <CopyButton value={r.txSignature} label="Copy transaction signature" />
                      </span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

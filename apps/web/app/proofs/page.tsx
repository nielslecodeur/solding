import type { Metadata } from "next";
import Link from "next/link";
import { data, DATA_IS_MOCK } from "@/lib/data";
import { RESOLUTION_RULE_URL, VENUE_LABEL, explorerTx } from "@/lib/constants";
import { pct, shortHash, strikePct, utc } from "@/lib/format";
import { MockNote } from "@/components/ui";
import { SideTag } from "@/components/portfolio/SideTag";
import { CopyButton } from "./CopyButton";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Proofs" };

const FOCUS = "rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400";
const TH = "px-4 py-3 font-medium";
const TD = "px-4 py-3.5";

export default async function ProofsPage() {
  const markets = await data.listMarkets({ status: "resolved" }).catch(() => []);
  const yes = markets.filter((m) => m.resolution?.outcome === "YES").length;

  return (
    <div className="space-y-6">
      <div className="max-w-3xl">
        <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Proofs of resolution</h1>
        <p className="mt-3 text-zinc-400">
          The pm-AMM has no oracle: the market creator (our keeper) resolves. So every resolution ships its evidence: the
          exact Phoenix funding samples used, their sha256 (written in a memo of the resolution transaction) and the TWAP
          computed from them, under a{" "}
          <a href={RESOLUTION_RULE_URL} target="_blank" rel="noreferrer" className={`font-medium text-brand-400 hover:underline ${FOCUS}`}>
            rule published before the first market
          </a>
          .
        </p>
        <div className="card mt-5 p-5 text-sm">
          <div className="label-mono">Verify one yourself</div>
          <code className="mt-3 block overflow-x-auto rounded-lg border border-line bg-surface-2 px-3 py-2.5 font-mono text-xs text-zinc-200">
            curl -s https://&lt;this-site&gt;/api/proof/&lt;market-id&gt; | sha256sum
          </code>
          <p className="mt-3 text-zinc-500">
            This site recomputes the samples from Phoenix&apos;s public API on every request (no stored files), hashes them with the same
            canonical JSON as the keeper, and compares the hash with the memo{" "}
            <code className="font-mono text-xs text-zinc-300">solding:v1:&lt;id&gt;:&lt;YES|NO&gt;:&lt;twap&gt;:&lt;sha256&gt;</code> of the resolution tx.
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 font-mono text-xs uppercase tracking-wider text-zinc-500">
        <span className="num">
          {markets.length} resolved markets · <span className="text-yes">{yes} YES</span> · <span className="text-no">{markets.length - yes} NO</span>
        </span>
        {DATA_IS_MOCK && <MockNote>mock data · signatures are placeholders</MockNote>}
      </div>

      <div className="card overflow-x-auto">
        <table className="num w-full min-w-[940px] text-sm">
          <thead>
            <tr className="label-mono border-b border-line text-left">
              <th className={TH}>Market</th>
              <th className={TH}>Window (UTC)</th>
              <th className={`${TH} text-right`}>TWAP</th>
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
          <tbody className="divide-y divide-line">
            {markets.length === 0 && (
              <tr>
                <td colSpan={9} className="px-4 py-10 text-center text-zinc-500">
                  No market resolved yet. The first 6h window resolves 5 min after it ends; proofs appear here automatically.
                </td>
              </tr>
            )}
            {markets.map((m) => {
              const r = m.resolution!;
              const s = m.spec;
              return (
                <tr key={s.id} id={s.id} className="scroll-mt-24 transition-colors hover:bg-surface-2 target:bg-brand-500/10">
                  <td className={TD}>
                    <Link href={`/market/${s.id}`} className={`font-medium text-zinc-100 hover:underline ${FOCUS}`}>
                      {s.asset} · {VENUE_LABEL[s.venue]}
                    </Link>
                    <div className="font-mono text-xs text-zinc-500">{m.windowHours}h TWAP</div>
                  </td>
                  <td className={`${TD} font-mono text-xs text-zinc-400`}>
                    {utc(s.windowStart, false)}
                    <br />→ {utc(s.windowEnd, false)}
                  </td>
                  <td className={`${TD} text-right font-semibold text-zinc-100`}>{pct(r.twapApr, 3)}</td>
                  <td className={`${TD} text-right text-zinc-400`}>&gt; {strikePct(s.strikeApr)}</td>
                  <td className={`${TD} whitespace-nowrap`}>
                    <SideTag side={r.outcome} />
                    {r.insufficientData && (
                      <span className="ml-1.5 text-xs text-amber-300" title="Coverage under 80%: resolves NO by rule">
                        low data
                      </span>
                    )}
                  </td>
                  <td className={`${TD} text-right`}>
                    <a href={`/api/proof/${s.id}`} className={`font-mono text-brand-400 hover:underline ${FOCUS}`} title="Download the samples JSON">
                      {r.sampleCount}/{m.windowHours}
                    </a>
                  </td>
                  <td className={TD}>
                    <span className="flex items-center gap-2">
                      <span className="font-mono text-xs text-zinc-300" title={r.samplesSha256}>
                        {shortHash(r.samplesSha256, 8)}
                      </span>
                      <CopyButton value={r.samplesSha256} label="Copy sha256" />
                    </span>
                  </td>
                  <td className={`${TD} whitespace-nowrap font-mono text-xs`}>
                    {r.hashMatchesMemo === true ? (
                      <span className="font-semibold text-mint">✓ match</span>
                    ) : r.hashMatchesMemo === false ? (
                      <span className="font-semibold text-rose-400" title={r.memoSha256 ?? ""}>
                        ✗ mismatch
                      </span>
                    ) : (
                      <span className="text-zinc-500">{r.memoSha256 ? "not recomputed" : "no memo"}</span>
                    )}
                  </td>
                  <td className={`${TD} font-mono text-xs`}>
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

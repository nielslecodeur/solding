import type { Metadata } from "next";
import Link from "next/link";
import { data, DATA_IS_MOCK } from "@/lib/data";
import { RESOLUTION_RULE_URL, VENUE_LABEL, explorerTx } from "@/lib/constants";
import { pct, shortHash, strikePct, utc } from "@/lib/format";
import { Badge, MockNote } from "@/components/ui";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Proofs" };

export default async function ProofsPage() {
  const markets = await data.listMarkets({ status: "resolved" }).catch(() => []);
  const yes = markets.filter((m) => m.resolution?.outcome === "YES").length;

  return (
    <div className="space-y-6">
      <div className="max-w-3xl">
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Proofs of resolution</h1>
        <p className="mt-2 text-zinc-600 dark:text-zinc-400">
          The pm-AMM has no oracle: the market creator (our keeper) resolves. So every resolution ships its evidence: the
          exact Phoenix funding samples used, their sha256 (written in a memo of the resolution transaction) and the TWAP
          computed from them, under a{" "}
          <a href={RESOLUTION_RULE_URL} target="_blank" rel="noreferrer" className="font-medium text-brand-600 hover:underline dark:text-brand-400">
            rule published before the first market
          </a>
          .
        </p>
        <div className="card mt-4 p-4 text-sm">
          <div className="font-semibold">Verify one yourself</div>
          <code className="mt-2 block overflow-x-auto rounded-md bg-zinc-100 px-3 py-2 font-mono text-xs dark:bg-zinc-800">
            curl -s https://&lt;this-site&gt;/api/proof/&lt;market-id&gt; | sha256sum
          </code>
          <p className="mt-2 text-zinc-500">
            This site recomputes the samples from Phoenix&apos;s public API on every request (no stored files), hashes them with the same
            canonical JSON as the keeper, and compares the hash with the memo{" "}
            <code className="font-mono text-xs">solding:v1:&lt;id&gt;:&lt;YES|NO&gt;:&lt;twap&gt;:&lt;sha256&gt;</code> of the resolution tx.
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 text-sm text-zinc-500">
        {markets.length} resolved markets · {yes} YES · {markets.length - yes} NO
        {DATA_IS_MOCK && <MockNote>mock data · signatures are placeholders</MockNote>}
      </div>

      <div className="card overflow-x-auto">
        <table className="num w-full min-w-[940px] text-sm">
          <thead>
            <tr className="border-b border-zinc-200 text-left text-xs text-zinc-500 dark:border-zinc-800">
              <th className="px-4 py-2.5 font-medium">Market</th>
              <th className="px-4 py-2.5 font-medium">Window (UTC)</th>
              <th className="px-4 py-2.5 text-right font-medium">TWAP</th>
              <th className="px-4 py-2.5 text-right font-medium">Strike</th>
              <th className="px-4 py-2.5 font-medium">Outcome</th>
              <th className="px-4 py-2.5 text-right font-medium">Samples</th>
              <th className="px-4 py-2.5 font-medium">sha256 (recomputed)</th>
              <th className="px-4 py-2.5 font-medium">Memo</th>
              <th className="px-4 py-2.5 font-medium">Resolution tx</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800/70">
            {markets.length === 0 && (
              <tr>
                <td colSpan={9} className="px-4 py-8 text-center text-zinc-500">
                  No market resolved yet. The first 6h window resolves 5 min after it ends; proofs appear here automatically.
                </td>
              </tr>
            )}
            {markets.map((m) => {
              const r = m.resolution!;
              const s = m.spec;
              return (
                <tr key={s.id} id={s.id} className="scroll-mt-24 target:bg-brand-50 dark:target:bg-brand-500/10">
                  <td className="px-4 py-2.5">
                    <Link href={`/market/${s.id}`} className="font-medium hover:underline">
                      {s.asset} · {VENUE_LABEL[s.venue]}
                    </Link>
                    <div className="text-xs text-zinc-500">{m.windowHours}h TWAP</div>
                  </td>
                  <td className="px-4 py-2.5 text-xs">
                    {utc(s.windowStart, false)}
                    <br />→ {utc(s.windowEnd, false)}
                  </td>
                  <td className="px-4 py-2.5 text-right font-semibold">{pct(r.twapApr, 3)}</td>
                  <td className="px-4 py-2.5 text-right">&gt; {strikePct(s.strikeApr)}</td>
                  <td className="px-4 py-2.5">
                    <Badge tone={r.outcome === "YES" ? "green" : "red"}>{r.outcome}</Badge>
                    {r.insufficientData && (
                      <span className="ml-1 text-xs text-amber-600" title="Coverage under 80%: resolves NO by rule">
                        low data
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-2.5 text-right">
                    <a href={`/api/proof/${s.id}`} className="text-brand-600 hover:underline dark:text-brand-400" title="Download the samples JSON">
                      {r.sampleCount}/{m.windowHours}
                    </a>
                  </td>
                  <td className="px-4 py-2.5 font-mono text-xs" title={r.samplesSha256}>
                    {shortHash(r.samplesSha256, 8)}
                  </td>
                  <td className="px-4 py-2.5 text-xs">
                    {r.hashMatchesMemo === true ? (
                      <span className="font-semibold text-emerald-600">✓ match</span>
                    ) : r.hashMatchesMemo === false ? (
                      <span className="font-semibold text-rose-600" title={r.memoSha256 ?? ""}>
                        ✗ mismatch
                      </span>
                    ) : (
                      <span className="text-zinc-500">{r.memoSha256 ? "not recomputed" : "no memo"}</span>
                    )}
                  </td>
                  <td className="px-4 py-2.5 font-mono text-xs">
                    {!r.txSignature ? (
                      <span className="text-zinc-500">—</span>
                    ) : r.mock ? (
                      <span className="text-zinc-500" title={r.txSignature}>
                        {shortHash(r.txSignature, 6)}
                      </span>
                    ) : (
                      <a href={explorerTx(r.txSignature)} target="_blank" rel="noreferrer" className="text-brand-600 hover:underline">
                        {shortHash(r.txSignature, 6)}
                      </a>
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

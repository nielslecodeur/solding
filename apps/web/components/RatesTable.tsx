import Link from "next/link";
import type { LatestRate } from "@/lib/data";
import { ASSETS, VENUES } from "@/lib/constants";
import { pct, utc } from "@/lib/format";
import { VenueTag } from "./ui";

export function RatesTable({ rates }: { rates: LatestRate[] }) {
  const get = (a: string, v: string) => rates.find((r) => r.asset === a && r.venue === v);
  const ts = rates[0]?.ts;
  return (
    <div className="card overflow-hidden">
      <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-line px-5 py-4">
        <h2 className="font-semibold text-white">Funding on every venue, %/yr</h2>
        {ts && <span className="label-mono normal-case tracking-normal">current hour · {utc(ts)}</span>}
      </div>
      <div className="overflow-x-auto">
        <table className="num w-full text-sm">
          <thead>
            <tr className="text-left">
              <th className="label-mono px-5 py-3 font-medium">Asset</th>
              {VENUES.map((v) => (
                <th key={v} className="px-5 py-3 text-right font-medium">
                  <VenueTag venue={v} />
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {ASSETS.map((a) => (
              <tr key={a} className="border-t border-line transition-colors hover:bg-surface-2">
                <td className="px-5 py-4 font-mono text-sm font-semibold text-white">{a}</td>
                {VENUES.map((v) => {
                  const r = get(a, v);
                  if (!r) return <td key={v} className="px-5 py-4 text-right text-zinc-600">—</td>;
                  return (
                    <td key={v} className="px-5 py-3 text-right">
                      <Link
                        href={`/?asset=${a}#markets`}
                        className="group block rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
                      >
                        <div className={`text-lg font-semibold group-hover:underline group-hover:underline-offset-4 ${r.apr < 0 ? "text-calm" : "text-white"}`}>
                          {pct(r.apr)}
                        </div>
                        <div className="font-mono text-[11px] text-zinc-500">last 24 h {pct(r.avg24hApr)}</div>
                      </Link>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="border-t border-line px-5 py-3 text-xs leading-relaxed text-zinc-500">
        Funding = the fee longs pay shorts every hour, shown as a yearly rate (current-hour estimate × 8,760). Negative = shorts pay longs. Markets use Phoenix only; Pacifica and Hyperliquid are shown for comparison. Updated every minute.
      </p>
    </div>
  );
}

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
      <div className="flex items-baseline justify-between border-b border-zinc-200 px-4 py-3 dark:border-zinc-800">
        <h2 className="font-semibold">Funding on every venue, %/yr</h2>
        {ts && <span className="text-xs text-zinc-500">current hour · {utc(ts)}</span>}
      </div>
      <div className="overflow-x-auto">
        <table className="num w-full text-sm">
          <thead>
            <tr className="text-left text-xs text-zinc-500">
              <th className="px-4 py-2 font-medium">Asset</th>
              {VENUES.map((v) => (
                <th key={v} className="px-4 py-2 text-right font-medium">
                  <VenueTag venue={v} />
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {ASSETS.map((a) => (
              <tr key={a} className="border-t border-zinc-100 dark:border-zinc-800/70">
                <td className="px-4 py-3 font-semibold">{a}</td>
                {VENUES.map((v) => {
                  const r = get(a, v);
                  if (!r) return <td key={v} className="px-4 py-3 text-right text-zinc-400">—</td>;
                  return (
                    <td key={v} className="px-4 py-2 text-right">
                      <Link href={`/?asset=${a}#markets`} className="group block">
                        <div className={`text-base font-semibold group-hover:underline ${r.apr < 0 ? "text-rose-600 dark:text-rose-400" : ""}`}>
                          {pct(r.apr)}
                        </div>
                        <div className="text-xs text-zinc-500">last 24 h {pct(r.avg24hApr)}</div>
                      </Link>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="border-t border-zinc-200 px-4 py-2 text-xs text-zinc-500 dark:border-zinc-800">
        Funding = the fee longs pay shorts every hour, shown as a yearly rate (current-hour estimate × 8,760). Negative = shorts pay longs. Markets use Phoenix only; Pacifica and Hyperliquid are shown for comparison. Updated every minute.
      </p>
    </div>
  );
}

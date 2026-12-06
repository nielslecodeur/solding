import Link from "next/link";
import type { ReactNode } from "react";
import type { LatestRate } from "@/lib/data";
import { ASSETS } from "@/lib/constants";
import { aprPct, fundingLevel, NORMAL_APR, NORMAL_BAND, strikeYr, type FundingLevel } from "@/lib/format";

// Three equal zones, each with its own scale, so the narrow "normal" band (Phoenix's floor) stays readable.
const CALM_MIN = 0; // funding at or below 0 %/yr pins the needle to the left end
const HOT_MAX = 0.15; // 15 %/yr and above pins it to the right end

function position(apr: number): number {
  const [lo, hi] = NORMAL_BAND;
  const clamp = (x: number) => Math.min(Math.max(x, 0), 1);
  if (apr < lo) return clamp((apr - CALM_MIN) / (lo - CALM_MIN)) / 3;
  if (apr <= hi) return 1 / 3 + clamp((apr - lo) / (hi - lo)) / 3;
  return 2 / 3 + clamp((apr - hi) / (HOT_MAX - hi)) / 3;
}

export const LEVEL: Record<FundingLevel, { word: string; tone: string; dot: string; line: string }> = {
  calm: {
    word: "Calm",
    tone: "text-sky-700 dark:text-sky-300",
    dot: "bg-sky-500",
    line: "below the normal level: fewer traders betting on a rise",
  },
  normal: {
    word: "Normal",
    tone: "text-zinc-700 dark:text-zinc-200",
    dot: "bg-zinc-400",
    line: `at the normal level (${strikeYr(NORMAL_APR)}): a quiet market`,
  },
  hot: {
    word: "Hot",
    tone: "text-orange-700 dark:text-orange-300",
    dot: "bg-orange-500",
    line: "above normal: lots of traders betting on a rise",
  },
};

/** Calm / normal / hot gauge for one funding value (annualized fraction). Server-safe, no hooks. */
export function FundingGauge({
  apr,
  label,
  sub,
  compact = false,
}: {
  apr: number | null;
  /** e.g. "SOL" */
  label?: ReactNode;
  sub?: ReactNode;
  compact?: boolean;
}) {
  const level = apr === null ? null : fundingLevel(apr);
  const L = level ? LEVEL[level] : null;
  const x = apr === null ? null : position(apr) * 100;
  return (
    <div className="min-w-0" data-testid="funding-gauge">
      <div className="flex items-baseline justify-between gap-2">
        <div className="flex items-baseline gap-2">
          {label && <span className="font-semibold">{label}</span>}
          <span className={`font-semibold ${compact ? "text-sm" : "text-lg"} ${L?.tone ?? "text-zinc-400"}`}>{L?.word ?? "No data"}</span>
        </div>
        {apr !== null && (
          <span className="num text-xs text-zinc-500" title="funding right now, as a yearly rate">
            {aprPct(apr)}
          </span>
        )}
      </div>
      <div className="relative mt-1.5" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={x ?? undefined} aria-label={L ? `Funding is ${L.word.toLowerCase()}` : "No funding data"}>
        <div className="flex h-2 gap-0.5 overflow-hidden rounded-full">
          <div className="flex-1 bg-sky-200 dark:bg-sky-500/30" />
          <div className="flex-1 bg-zinc-200 dark:bg-zinc-700" />
          <div className="flex-1 bg-orange-200 dark:bg-orange-500/30" />
        </div>
        {x !== null && (
          <div
            className={`absolute top-1/2 h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow dark:border-zinc-900 ${L?.dot}`}
            style={{ left: `${x}%` }}
          />
        )}
      </div>
      {!compact && (
        <div className="mt-1 flex justify-between text-[10px] uppercase tracking-wide text-zinc-400">
          <span>calm</span>
          <span>normal</span>
          <span>hot</span>
        </div>
      )}
      {(sub || (!compact && L)) && <div className="mt-1 text-xs text-zinc-500">{sub ?? L?.line}</div>}
    </div>
  );
}

/** Hero card: calm / normal / hot for each asset on Phoenix (the venue markets settle on). */
export function FundingNow({ rates, details }: { rates: LatestRate[]; details?: ReactNode }) {
  const phoenix = (a: string) => rates.find((r) => r.venue === "phoenix" && r.asset === a) ?? null;
  return (
    <div className="card p-4 sm:p-5" data-testid="funding-now">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="font-semibold">Funding right now</h2>
        <span className="text-xs text-zinc-500">Phoenix · updated every minute</span>
      </div>
      <p className="mt-1 text-sm text-zinc-500">
        Funding = the fee traders betting on a rise (longs) pay those betting on a fall (shorts), every hour.
      </p>
      <div className="mt-4 space-y-4">
        {ASSETS.map((a) => {
          const r = phoenix(a);
          return (
            <Link key={a} href={`/?asset=${a}#markets`} className="block rounded-lg px-2 py-1.5 hover:bg-zinc-50 dark:hover:bg-zinc-800/40">
              <FundingGauge
                apr={r?.apr ?? null}
                label={a}
                sub={r ? `${LEVEL[fundingLevel(r.apr)].line} · last 24 h: ${aprPct(r.avg24hApr)}` : "no data right now"}
              />
            </Link>
          );
        })}
      </div>
      {details}
    </div>
  );
}

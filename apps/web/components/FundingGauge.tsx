import Link from "next/link";
import type { ReactNode } from "react";
import type { LatestRate } from "@/lib/data";
import { ASSETS } from "@/lib/constants";
import { apr as aprText, fundingLevel, NORMAL_APR, NORMAL_BAND, perp, strikeApr, type FundingLevel } from "@/lib/format";
import { LiveFundingGauge } from "./phoenix/LiveFundingGauge";

// Three equal zones, each with its own scale, so the narrow baseline band (where Phoenix funding usually sits when
// markets are calm) stays readable.
const CALM_MIN = 0; // funding at or below 0% APR pins the needle to the left end
const HOT_MAX = 0.15; // 15% APR and above pins it to the right end

function position(apr: number): number {
  const [lo, hi] = NORMAL_BAND;
  const clamp = (x: number) => Math.min(Math.max(x, 0), 1);
  if (apr < lo) return clamp((apr - CALM_MIN) / (lo - CALM_MIN)) / 3;
  if (apr <= hi) return 1 / 3 + clamp((apr - lo) / (hi - lo)) / 3;
  return 2 / 3 + clamp((apr - hi) / (HOT_MAX - hi)) / 3;
}

// Diverging scale: calm (cool) / baseline (neutral gray) / hot (warm). Color lives on marks (dot, zone);
// words and numbers stay in text inks, so the level is never color-alone.
export const LEVEL: Record<FundingLevel, { word: string; tone: string; dot: string; zone: string; line: string }> = {
  calm: {
    word: "Calm",
    tone: "text-zinc-100",
    dot: "bg-calm",
    zone: "bg-calm",
    line: "below the baseline: longs pay less, shorts and carry earn less",
  },
  normal: {
    word: "Baseline",
    tone: "text-zinc-100",
    dot: "bg-normal",
    zone: "bg-normal",
    line: `at the Phoenix baseline (${strikeApr(NORMAL_APR)}): longs pay shorts the base rate`,
  },
  hot: {
    word: "Hot",
    tone: "text-zinc-100",
    dot: "bg-hot",
    zone: "bg-hot",
    line: "above the baseline: longs are crowded and paying up",
  },
};

const ZONES: FundingLevel[] = ["calm", "normal", "hot"];

/** Calm / baseline / hot gauge for one funding value (annualized fraction). Server-safe, no hooks. */
export function FundingGauge({
  apr,
  label,
  sub,
  compact = false,
}: {
  apr: number | null;
  /** e.g. "SOL-PERP" */
  label?: ReactNode;
  sub?: ReactNode;
  compact?: boolean;
}) {
  const level = apr === null ? null : fundingLevel(apr);
  const L = level ? LEVEL[level] : null;
  const x = apr === null ? null : position(apr) * 100;
  return (
    <div className="min-w-0" data-testid="funding-gauge">
      <div className={`flex justify-between gap-3 ${compact ? "items-baseline" : "items-end"}`}>
        <div className="min-w-0">
          {label && (
            <div className={compact ? "text-sm font-semibold text-white" : "font-mono text-xs font-medium uppercase tracking-[0.12em] text-zinc-400"}>
              {label}
            </div>
          )}
          <div className={`flex items-center gap-1.5 font-semibold ${compact ? "mt-0.5 text-sm" : "mt-1.5 text-base"} ${L?.tone ?? "text-zinc-500"}`}>
            {L && <span aria-hidden className={`h-2 w-2 shrink-0 rounded-full ${L.dot}`} />}
            {L?.word ?? "No data"}
          </div>
        </div>
        {apr !== null &&
          (compact ? (
            <span className="num font-mono text-xs text-zinc-400" title="funding right now, annualized (APR); positive = longs pay shorts">
              {aprText(apr)}
            </span>
          ) : (
            <span className="num shrink-0 text-right" title="funding right now, annualized (APR); positive = longs pay shorts">
              <span className="text-3xl font-semibold tracking-tight text-white sm:text-4xl">{(apr * 100).toFixed(2)}%</span>
              <span className="ml-1 font-mono text-xs text-zinc-500">APR</span>
            </span>
          ))}
      </div>
      <div
        className={`relative ${compact ? "mt-2" : "mt-3"}`}
        role="meter"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={x ?? undefined}
        aria-label={L ? `Funding level: ${L.word.toLowerCase()}` : "No funding data"}
      >
        <div className="flex h-1.5 gap-0.5 overflow-hidden rounded-full">
          {ZONES.map((z) => (
            <div key={z} className={`flex-1 ${LEVEL[z].zone} ${z === level ? "" : "opacity-25"}`} />
          ))}
        </div>
        {x !== null && (
          <div
            aria-hidden
            className="absolute top-1/2 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white ring-[3px] ring-surface"
            style={{ left: `${x}%` }}
          />
        )}
      </div>
      {!compact && (
        <div className="mt-1.5 flex justify-between font-mono text-[10px] uppercase tracking-wider text-zinc-500">
          <span>calm</span>
          <span>baseline</span>
          <span>hot</span>
        </div>
      )}
      {(sub || (!compact && L)) && <div className="mt-1.5 text-xs leading-relaxed text-zinc-500">{sub ?? L?.line}</div>}
    </div>
  );
}

/**
 * Hero card: live Phoenix funding per perp (the venue markets settle on), perps-native labels. Each gauge reads the
 * same live store as the ticker strip (LiveFundingGauge), so the hero and the strip always agree.
 */
export function FundingNow({ rates, details, stats }: { rates: LatestRate[]; details?: ReactNode; stats?: ReactNode }) {
  const phoenix = (a: string) => rates.find((r) => r.venue === "phoenix" && r.asset === a) ?? null;
  return (
    <div className="rounded-2xl border border-line-strong bg-surface/95 p-5 shadow-2xl shadow-black/60 sm:p-6" data-testid="funding-now">
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-mono text-xs font-medium uppercase tracking-[0.12em] text-zinc-300">Phoenix funding · now</h2>
        <span className="pill-live">
          <span aria-hidden className="h-1.5 w-1.5 animate-pulse rounded-full bg-mint motion-reduce:animate-none" />
          Live
        </span>
      </div>
      <p className="mt-3 text-sm leading-relaxed text-zinc-400">
        Positive APR = <span className="font-medium text-zinc-200">longs pay shorts</span>, settled every hour. Baseline:{" "}
        <span className="num font-mono text-zinc-200">{strikeApr(NORMAL_APR)}</span>, where funding usually sits when markets are calm.
      </p>
      <div className="mt-1 font-mono text-[11px] text-zinc-500">Phoenix public API · refreshes every 20 s</div>
      <div className="mt-4 divide-y divide-line">
        {ASSETS.map((a) => {
          const r = phoenix(a);
          return (
            <Link
              key={a}
              href={`/?asset=${a}#markets`}
              className="-mx-3 block rounded-xl px-3 py-4 transition-colors duration-150 hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-brand-400"
            >
              <LiveFundingGauge asset={a} initialApr={r?.apr ?? null} avg24hApr={r?.avg24hApr ?? null} label={perp(a)} />
            </Link>
          );
        })}
      </div>
      {stats && <div className="mt-4 grid grid-cols-3 gap-px overflow-hidden rounded-xl border border-line bg-line">{stats}</div>}
      {details}
    </div>
  );
}

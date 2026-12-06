import Link from "next/link";
import type { ReactNode } from "react";
import type { MarketView } from "@/lib/data";
import { aprPct, inWords, strikeLine, windowWords } from "@/lib/format";
import { LocalTime } from "./LocalTime";

/**
 * "Who's winning right now" banner for a market page.
 *  open     : trading closes in 3 h, the 24-hour average starts then (+ where funding is right now)
 *  window   : Right now YES is winning: 11.02 %/yr vs the 10.95 % normal level · 7 h left
 *  waiting  : window over, result being posted
 *  resolved : Result: NO, funding averaged 10.84 %/yr + link to the proof
 */
export function LiveBanner({
  m,
  now,
  runningAvg,
  hoursSettled,
  currentApr,
}: {
  m: MarketView;
  now: number;
  /** Average of the settled hourly funding inside the window so far (null = none yet). */
  runningAvg: number | null;
  hoursSettled: number;
  /** Funding right now (current hour estimate), annualized. */
  currentApr: number | null;
}) {
  const s = m.spec;
  const r = m.resolution;
  const line = strikeLine(s.strikeApr);
  const w = windowWords(s);
  const wAdj = w.replace(/ hours?$/, "-hour"); // "24-hour"

  if (r) {
    const yes = r.outcome === "YES";
    return (
      <Box tone={yes ? "yes" : "no"} testId="live-banner" hero>
        <div className="text-4xl font-semibold tracking-tight text-white sm:text-6xl">
          Result: <span className={yes ? "text-yes" : "text-no"}>{yes ? "YES" : "NO"}</span>
          <span className="mt-3 block text-lg font-normal tracking-normal text-zinc-300 sm:text-xl">
            {r.outcome === "INVALID"
              ? "— not enough funding data was published (under 80 % of the hours), so NO by rule"
              : `— funding averaged ${aprPct(r.twapApr)}`}
          </span>
        </div>
        <div className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-3 text-sm text-zinc-400">
          <span>
            {yes ? "Above" : "Not above"} {line}: {yes ? "YES" : "NO"} shares pay $1 each, {yes ? "NO" : "YES"} shares pay $0.
          </span>
          <Link
            href={`/proofs#${s.id}`}
            className="inline-flex h-10 items-center rounded-xl bg-white px-4 font-semibold text-black transition-colors hover:bg-zinc-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
          >
            See the proof →
          </Link>
        </div>
      </Box>
    );
  }

  if (m.status === "open") {
    const lead = currentApr === null ? null : currentApr > s.strikeApr ? "YES" : "NO";
    return (
      <Box tone="brand" testId="live-banner">
        <div className="text-xl font-semibold tracking-tight text-white sm:text-2xl">
          Trading closes in <span className="num text-brand-400">{inWords(m.tradingEndsAt - now)}</span> — the {wAdj} average starts then
        </div>
        <div className="mt-2 text-sm text-zinc-400">
          Closes <LocalTime ts={m.tradingEndsAt} className="text-zinc-200" />, result after <LocalTime ts={s.windowEnd} className="text-zinc-200" />.
          {lead && currentApr !== null && (
            <>
              {" "}
              If funding stayed where it is right now (<span className="num text-zinc-200">{aprPct(currentApr)}</span>),{" "}
              <b className={lead === "YES" ? "text-yes" : "text-no"}>{lead}</b> would win.
            </>
          )}
        </div>
      </Box>
    );
  }

  if (now < s.windowEnd) {
    const left = inWords(s.windowEnd - now);
    if (runningAvg === null)
      return (
        <Box tone="neutral" testId="live-banner" live>
          <div className="text-xl font-semibold tracking-tight text-white sm:text-2xl">
            The {wAdj} average has started · <span className="num">{left}</span> left
          </div>
          <div className="mt-2 text-sm text-zinc-400">The first hourly funding payment lands within the hour. Trading is closed.</div>
        </Box>
      );
    const lead = runningAvg > s.strikeApr ? "YES" : "NO";
    return (
      <Box tone={lead === "YES" ? "yes" : "no"} testId="live-banner" live>
        <div className="text-xl font-semibold tracking-tight text-white sm:text-3xl">
          Right now <span className={lead === "YES" ? "text-yes" : "text-no"}>{lead}</span> is winning:{" "}
          <span className="num">{aprPct(runningAvg)}</span> vs {line} · <span className="num">{left}</span> left
        </div>
        <div className="mt-2 text-sm text-zinc-400">
          Average of the {hoursSettled} hourly payment{hoursSettled === 1 ? "" : "s"} so far. It can still change until{" "}
          <LocalTime ts={s.windowEnd} className="text-zinc-200" />. Trading is closed.
        </div>
      </Box>
    );
  }

  return (
    <Box tone="neutral" testId="live-banner" live>
      <div className="text-xl font-semibold tracking-tight text-white sm:text-2xl">The {w} are over — the result is being posted</div>
      <div className="mt-2 text-sm text-zinc-400">
        {runningAvg !== null && (
          <>
            Funding averaged about <span className="num text-zinc-200">{aprPct(runningAvg)}</span> ({runningAvg > s.strikeApr ? "YES" : "NO"} so far).{" "}
          </>
        )}
        Results go on-chain a few minutes after the end, with a public proof.
      </div>
    </Box>
  );
}

type Tone = "yes" | "no" | "brand" | "neutral";

const TONE: Record<Tone, { border: string; glow: string; dots: string }> = {
  yes: { border: "border-yes/30", glow: "from-yes/10", dots: "dot-grid" },
  no: {
    border: "border-no-mark/40",
    glow: "from-no-mark/10",
    dots: "bg-[radial-gradient(var(--color-no-mark)_1px,transparent_1.2px)] bg-[length:6px_6px]",
  },
  brand: { border: "border-brand-500/35", glow: "from-brand-500/10", dots: "dot-grid-purple" },
  neutral: { border: "border-line-strong", glow: "from-white/[0.03]", dots: "" },
};

/** Banner frame: dark card, tinted border + soft top glow, dot-matrix frame (strong on the resolved hero). */
function Box({ tone, children, testId, hero, live }: { tone: Tone; children: ReactNode; testId?: string; hero?: boolean; live?: boolean }) {
  const t = TONE[tone];
  return (
    <div
      className={`relative overflow-hidden rounded-2xl border bg-surface ${t.border} ${hero ? "px-6 py-9 sm:px-10 sm:py-12" : "px-5 py-5 sm:px-6"}`}
      data-testid={testId}
      role="status"
    >
      <div aria-hidden className={`pointer-events-none absolute inset-0 bg-gradient-to-b to-transparent ${t.glow}`} />
      {t.dots && <div aria-hidden className={`pointer-events-none absolute inset-0 mask-frame ${t.dots} ${hero ? "opacity-70" : "opacity-25"}`} />}
      {live && (
        <span aria-hidden className="absolute right-5 top-5 flex h-2 w-2">
          <span className="absolute inline-flex h-full w-full rounded-full bg-mint opacity-60 motion-safe:animate-ping" />
          <span className="relative inline-flex h-2 w-2 rounded-full bg-mint" />
        </span>
      )}
      <div className={`relative ${live ? "pr-6" : ""}`}>{children}</div>
    </div>
  );
}

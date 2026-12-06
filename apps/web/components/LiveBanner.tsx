import Link from "next/link";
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
      <Box tone={yes ? "green" : "red"} testId="live-banner">
        <div className="text-2xl font-bold sm:text-3xl">
          Result: {yes ? "YES" : "NO"}
          <span className="ml-2 text-base font-medium sm:text-lg">
            {r.outcome === "INVALID"
              ? "— not enough funding data was published (under 80 % of the hours), so NO by rule"
              : `— funding averaged ${aprPct(r.twapApr)}`}
          </span>
        </div>
        <div className="mt-1 text-sm opacity-90">
          {yes ? "Above" : "Not above"} {line}: {yes ? "YES" : "NO"} shares pay $1 each, {yes ? "NO" : "YES"} shares pay $0.{" "}
          <Link href={`/proofs#${s.id}`} className="font-semibold underline underline-offset-2">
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
        <div className="text-lg font-semibold">
          Trading closes in {inWords(m.tradingEndsAt - now)} — the {wAdj} average starts then
        </div>
        <div className="mt-1 text-sm opacity-90">
          Closes <LocalTime ts={m.tradingEndsAt} />, result after <LocalTime ts={s.windowEnd} />.
          {lead && currentApr !== null && (
            <>
              {" "}
              If funding stayed where it is right now ({aprPct(currentApr)}), <b>{lead}</b> would win.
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
        <Box tone="amber" testId="live-banner">
          <div className="text-lg font-semibold">The {wAdj} average has started · {left} left</div>
          <div className="mt-1 text-sm opacity-90">The first hourly funding payment lands within the hour. Trading is closed.</div>
        </Box>
      );
    const lead = runningAvg > s.strikeApr ? "YES" : "NO";
    return (
      <Box tone={lead === "YES" ? "green" : "red"} testId="live-banner">
        <div className="text-lg font-semibold sm:text-xl">
          Right now {lead} is winning: {aprPct(runningAvg)} vs {line} · {left} left
        </div>
        <div className="mt-1 text-sm opacity-90">
          Average of the {hoursSettled} hourly payment{hoursSettled === 1 ? "" : "s"} so far. It can still change until{" "}
          <LocalTime ts={s.windowEnd} />. Trading is closed.
        </div>
      </Box>
    );
  }

  return (
    <Box tone="amber" testId="live-banner">
      <div className="text-lg font-semibold">The {w} are over — the result is being posted</div>
      <div className="mt-1 text-sm opacity-90">
        {runningAvg !== null && (
          <>
            Funding averaged about {aprPct(runningAvg)} ({runningAvg > s.strikeApr ? "YES" : "NO"} so far).{" "}
          </>
        )}
        Results go on-chain a few minutes after the end, with a public proof.
      </div>
    </Box>
  );
}

function Box({ tone, children, testId }: { tone: "green" | "red" | "amber" | "brand"; children: React.ReactNode; testId?: string }) {
  const tones = {
    green: "border-emerald-300 bg-emerald-50 text-emerald-900 dark:border-emerald-500/40 dark:bg-emerald-500/10 dark:text-emerald-100",
    red: "border-rose-300 bg-rose-50 text-rose-900 dark:border-rose-500/40 dark:bg-rose-500/10 dark:text-rose-100",
    amber: "border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-100",
    brand: "border-brand-400/50 bg-brand-50 text-brand-700 dark:border-brand-500/40 dark:bg-brand-500/10 dark:text-brand-100",
  };
  return (
    <div className={`rounded-xl border px-4 py-3 sm:px-5 ${tones[tone]}`} data-testid={testId} role="status">
      {children}
    </div>
  );
}

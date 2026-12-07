// One-click onboarding ("Play with free practice money"): plain-English steps and failure messages.
// Under the hood (never said on the main path, see docs/UX_COPY.md):
//   step 1 = create the burner keypair (localStorage), step 2 = Spark faucet 1,000 mUSDC (or, when it refuses,
//   Solding's fallback: SPONSOR_MUSDC_FALLBACK mUSDC, default 100, from /api/sponsor), step 3 = 0.01 devnet SOL from
//   /api/sponsor (fees + token-account rent). Step 3 always runs, even when no practice money could be added.
import { faucetScope, type FundResult, type FundingOutcome, type SponsorResult, type SponsorSkip } from "./burner";

export type OnboardStep = 1 | 2 | 3;

export const ONBOARD_STEPS: Record<OnboardStep, string> = {
  1: "Creating your practice account",
  2: "Adding free practice money",
  3: "Turning on free trading (we cover the fees)",
};

/** SOL needed for fees + the 2 YES/NO token accounts of a first bet on a market. */
export const MIN_SOL = 0.003;
/** Below this, the practice account counts as empty. */
export const MIN_USDC = 1;

/** A failure explained to a non-crypto user. `detail` is the technical text, shown collapsed. */
export interface FriendlyError {
  title: string;
  message: string;
  detail?: string;
  /** Show a "Try again" button (false when trying again now would just fail again). */
  retryable: boolean;
  /** Seconds until it's worth trying again, when known. */
  retryAfterSec?: number;
}

export interface OnboardingState {
  phase: "idle" | "running" | "done" | "error";
  step: OnboardStep;
  error: FriendlyError | null;
  /** Plain-English note for a finished setup, e.g. "Spark's faucet is busy today, so we gave you $100…". */
  notice: string | null;
}

export const ONBOARDING_IDLE: OnboardingState = { phase: "idle", step: 1, error: null, notice: null };

/** "about 6 h" / "about 37 min" from seconds; null when unknown. */
export function waitText(sec?: number): string | null {
  if (!sec || !(sec > 0)) return null;
  if (sec >= 90 * 60) return `about ${Math.round(sec / 3600)} h`;
  return `about ${Math.max(1, Math.ceil(sec / 60))} min`;
}

/** A "Try again" button only makes sense when the wait is short. */
const SHORT_WAIT_SEC = 10 * 60;

const money0 = (x: number) => `$${Math.round(x).toLocaleString("en-US")}`;

/** Why Solding's fallback play money didn't come either, from the sponsor reply. */
function fallbackSkip(fb: SponsorResult | null | undefined): SponsorSkip | null {
  if (!fb) return null;
  if (fb.musdcSkip) return fb.musdcSkip;
  if (!fb.ok) return { code: fb.code ?? (fb.status ? `http_${fb.status}` : "unreachable"), error: fb.error };
  return null;
}

/**
 * Practice money failed: Spark's faucet refused and Solding's fallback (if tried) didn't pay either.
 * Says how long to wait (parsed from the faucet's "try again in 6 h") and only offers "Try again" when that's soon.
 */
export function faucetFailure(r: Extract<FundResult, { ok: false }>, fallback?: SponsorResult | null): FriendlyError {
  const skip = fallbackSkip(fallback);
  const detail = [r.error, skip?.error].filter(Boolean).join(" · ");
  const backup =
    skip?.code === "musdc_recent"
      ? " We already topped this account up from our own reserve today."
      : skip && /musdc_empty|musdc_off/.test(skip.code)
        ? " Our own backup supply is empty right now too."
        : "";
  const saved = " Your practice account is saved in this browser, so you won't lose your place.";
  const alt = " You can also use your own Solana wallet set to devnet.";

  if (r.status === 429) {
    const sec = r.retryAfterSec;
    const wait = waitText(sec);
    const scope = faucetScope(r.error);
    const why =
      scope === "global"
        ? "Spark's faucet, which hands out the practice money, has reached its limit for today."
        : scope === "ip"
          ? "Practice money is limited to a few claims per day from each network, and yours are used up."
          : scope === "wallet"
            ? "This account already got practice money in the last hour."
            : "The practice-money faucet has reached its limit for now.";
    const soon = sec !== undefined && sec <= SHORT_WAIT_SEC;
    return {
      title: scope === "global" ? "Today's free practice money has run out" : "No more practice money for now",
      message: `${why}${backup} ${wait ? `Come back in ${wait}.` : "Please come back later."}${alt}${saved}`,
      detail,
      retryable: soon,
      retryAfterSec: sec,
    };
  }
  if (!r.status)
    return {
      title: "We couldn't reach the practice-money service",
      message: `Check your internet connection and try again.${backup}`,
      detail,
      retryable: true,
    };
  return {
    title: "Practice money isn't available right now",
    message: `The service that hands it out had a hiccup.${backup} Try again in a minute.${alt}`,
    detail,
    retryable: true,
  };
}

/** /api/sponsor fee-credit (SOL) failure. Returns null when the account is in fact fine (already funded). */
export function sponsorFailure(r: { error: string; status?: number }): FriendlyError | null {
  if (r.status === 409) return null; // "already sponsored" / "already has devnet SOL": nothing to do
  if (r.status === 429 && /IP/i.test(r.error))
    return {
      title: "You've set up several practice accounts today",
      message:
        "To keep it fair, each connection can start a few practice accounts per day. Keep using the one in this browser, or come back tomorrow.",
      detail: r.error,
      retryable: false,
    };
  if (r.status === 429)
    return {
      title: "Lots of new players right now",
      message: "Please try again in a few minutes.",
      detail: r.error,
      retryable: true,
    };
  if (r.status === 503)
    return {
      title: "Free trading is paused for a moment",
      message: "We've run out of the credits we use to cover trading fees. Please try again later, or use your own Solana wallet below.",
      detail: r.error,
      retryable: true,
    };
  if (!r.status)
    return { title: "We couldn't reach Solding", message: "Check your internet connection and try again.", detail: r.error, retryable: true };
  return { title: "Setup didn't finish", message: "Something went wrong on our side. Try again in a minute.", detail: r.error, retryable: true };
}

/** Fee-credit part of a sponsor reply: a skip reason counts as a failure only when the account still lacks SOL. */
function feeFailure(sp: SponsorResult): FriendlyError | null {
  const skip = sp.solSkip;
  if (skip) return /_held$|_done$/.test(skip.code) ? null : sponsorFailure({ error: skip.error, status: skip.code === "sol_empty" ? 503 : 502 });
  if (sp.ok) return null;
  return sponsorFailure(sp);
}

export interface FundingVerdict {
  /** null = the account is ready (or as ready as it can be without an error worth showing). */
  error: FriendlyError | null;
  /** Step the error belongs to (2 = practice money, 3 = fee credit). */
  errorStep: OnboardStep;
  /** Shown on success, e.g. when Solding's fallback paid instead of Spark's faucet. */
  notice: string | null;
  usdcAdded: number;
  usdcSource: "spark" | "solding" | null;
  solAdded: number;
}

/** Turn one funding run (Spark faucet + Solding sponsor) into what the UI says. Practice money errors win. */
export function fundingVerdict(o: FundingOutcome): FundingVerdict {
  const sp = o.sponsor;
  const v: FundingVerdict = { error: null, errorStep: 2, notice: null, usdcAdded: 0, usdcSource: null, solAdded: sp?.ok ? sp.sol : 0 };

  let moneyErr: FriendlyError | null = null;
  if (o.needUsdc && o.spark) {
    if (o.spark.ok) {
      v.usdcAdded = o.spark.amount;
      v.usdcSource = "spark";
    } else if (sp?.ok && sp.musdc > 0) {
      v.usdcAdded = sp.musdc;
      v.usdcSource = "solding";
      v.notice =
        o.spark.status === 429
          ? `Spark's faucet is busy today, so we gave you ${money0(sp.musdc)} of play money to start.`
          : `Spark's faucet isn't answering right now, so we gave you ${money0(sp.musdc)} of play money to start.`;
    } else if (fallbackSkip(sp)?.code !== "musdc_held") {
      moneyErr = faucetFailure(o.spark, sp);
    }
  }

  const feeErr = o.needSol && sp ? feeFailure(sp) : null;
  if (moneyErr) {
    v.error = moneyErr;
    v.errorStep = 2;
  } else if (feeErr) {
    v.error = feeErr;
    v.errorStep = 3;
  }
  return v;
}

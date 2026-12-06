// One-click onboarding ("Play with $1,000 practice money"): plain-English steps and failure messages.
// Under the hood (never said on the main path, see docs/UX_COPY.md):
//   step 1 = create the burner keypair (localStorage), step 2 = Spark faucet 1,000 mUSDC,
//   step 3 = 0.01 devnet SOL from /api/sponsor (fees + token-account rent).
import type { FundResult } from "./burner";

export type OnboardStep = 1 | 2 | 3;

export const ONBOARD_STEPS: Record<OnboardStep, string> = {
  1: "Creating your practice account",
  2: "Adding $1,000 practice money",
  3: "Turning on free betting (we cover the fees)",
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
  /** Show a "Try again" button. */
  retryable: boolean;
}

export interface OnboardingState {
  phase: "idle" | "running" | "done" | "error";
  step: OnboardStep;
  error: FriendlyError | null;
}

export const ONBOARDING_IDLE: OnboardingState = { phase: "idle", step: 1, error: null };

const minutes = (sec?: number) => (sec && sec > 0 ? Math.max(1, Math.ceil(sec / 60)) : null);

/** Spark faucet (step 2) failure. */
export function faucetFailure(r: Extract<FundResult, { ok: false }>): FriendlyError {
  const wait = minutes(r.retryAfterSec);
  if (r.status === 429) {
    const daily = /daily/i.test(r.error);
    return {
      title: "The free practice money has hit its limit for now",
      message:
        `Practice money is handed out in small amounts to keep things fair${daily ? ", and today's quota is used up" : ""}. ` +
        (wait ? `Please try again in about ${wait} min.` : "Please try again in an hour or so.") +
        " Your practice account is saved in this browser, so you won't lose your place.",
      detail: r.error,
      retryable: true,
    };
  }
  if (!r.status)
    return {
      title: "We couldn't reach the practice-money service",
      message: "Check your internet connection and try again.",
      detail: r.error,
      retryable: true,
    };
  return {
    title: "Practice money isn't available right now",
    message: "The service that hands it out had a hiccup. Try again in a minute.",
    detail: r.error,
    retryable: true,
  };
}

/** /api/sponsor (step 3) failure. Returns null when the account is in fact fine (already funded). */
export function sponsorFailure(r: Extract<FundResult, { ok: false }>): FriendlyError | null {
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
      title: "Free betting is paused for a moment",
      message: "We've run out of the credits we use to cover betting fees. Please try again later, or use your own Solana wallet below.",
      detail: r.error,
      retryable: true,
    };
  if (!r.status)
    return { title: "We couldn't reach Solding", message: "Check your internet connection and try again.", detail: r.error, retryable: true };
  return { title: "Setup didn't finish", message: "Something went wrong on our side. Try again in a minute.", detail: r.error, retryable: true };
}

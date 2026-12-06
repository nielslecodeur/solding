"use client";

// One-click onboarding: "Play with $1,000 practice money" (practice account + practice money + fee credits),
// with a 3-step progress and friendly failures. Usable anywhere (bet slip, home page, header popover).
import { useWalletModal } from "@solana/wallet-adapter-react-ui";
import type { ReactNode } from "react";
import { ONBOARD_STEPS, type FriendlyError, type OnboardStep } from "@/lib/onboarding";
import { useTrader } from "../Providers";

/** Big primary button + progress + error. Renders nothing once a wallet is connected. */
export function PracticeStart({ showWalletLink = true, label = "Play with $1,000 practice money" }: { showWalletLink?: boolean; label?: string }) {
  const { onboarding, startPractice, kind } = useTrader();
  if (kind === "wallet") return null;
  const running = onboarding.phase === "running";
  return (
    <div className="space-y-2" data-testid="practice-start">
      {running ? (
        <OnboardingProgress step={onboarding.step} />
      ) : (
        <>
          {onboarding.phase === "error" && onboarding.error && <ErrorNote error={onboarding.error} step={onboarding.step} />}
          {!(onboarding.phase === "error" && onboarding.error && !onboarding.error.retryable) && (
            <button
              onClick={() => startPractice()}
              className="w-full rounded-xl bg-brand-600 px-4 py-3 text-base font-semibold text-white shadow-sm hover:bg-brand-700"
              data-testid="practice-button"
            >
              {onboarding.phase === "error" ? "Try again" : label}
            </button>
          )}
          {onboarding.phase !== "error" && (
            <p className="text-center text-xs text-zinc-500">Free, no sign-up, nothing to install. Play money only: nothing real at stake.</p>
          )}
        </>
      )}
      {showWalletLink && !running && <WalletLink className="block w-full text-center" />}
    </div>
  );
}

/** "Step 2 of 3 · Adding $1,000 practice money" with a progress bar and the step list. */
export function OnboardingProgress({ step, compact = false }: { step: OnboardStep; compact?: boolean }) {
  return (
    <div className="rounded-xl border border-brand-100 bg-brand-50 p-3 dark:border-brand-500/30 dark:bg-brand-500/10" role="status" aria-live="polite">
      <div className="flex items-center justify-between text-xs font-medium text-brand-700 dark:text-brand-400">
        <span>Getting you set up</span>
        <span className="num">Step {step} of 3</span>
      </div>
      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-brand-100 dark:bg-brand-500/20">
        <div className="h-full rounded-full bg-brand-600 transition-all duration-500" style={{ width: `${(step / 3) * 100}%` }} />
      </div>
      {!compact && (
        <ol className="mt-3 space-y-1 text-sm">
          {([1, 2, 3] as const).map((s) => (
            <li key={s} className={`flex items-center gap-2 ${s > step ? "text-zinc-400" : ""}`}>
              <span className="w-4 text-center">{s < step ? "✓" : s === step ? <Spinner /> : "·"}</span>
              {ONBOARD_STEPS[s]}
            </li>
          ))}
        </ol>
      )}
      {compact && <div className="mt-2 text-sm">{ONBOARD_STEPS[step]}…</div>}
    </div>
  );
}

/** Friendly error box with the technical text tucked into a collapsed "Details". */
export function ErrorNote({ error, step, children }: { error: Pick<FriendlyError, "title" | "message" | "detail">; step?: OnboardStep; children?: ReactNode }) {
  return (
    <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200" role="alert">
      <div className="font-semibold">{error.title}</div>
      <p className="mt-0.5">{error.message}</p>
      {children}
      {error.detail && (
        <details className="mt-1.5 text-xs opacity-80">
          <summary className="cursor-pointer select-none">Details</summary>
          <p className="mt-1 break-words font-mono">
            {step ? `Step ${step} of 3 · ` : ""}
            {error.detail}
          </p>
        </details>
      )}
    </div>
  );
}

/** Small secondary link for people who already use a Solana wallet (Solflare, Phantom…). */
export function WalletLink({ className = "" }: { className?: string }) {
  const { setVisible } = useWalletModal();
  return (
    <button
      onClick={() => setVisible(true)}
      className={`text-xs text-zinc-500 underline-offset-2 hover:text-zinc-900 hover:underline dark:hover:text-white ${className}`}
      title="Connect Solflare, Phantom or any Solana wallet set to devnet"
    >
      I have a Solana wallet
    </button>
  );
}

function Spinner() {
  return <span className="inline-block h-3 w-3 animate-spin rounded-full border-2 border-brand-600 border-t-transparent align-[-1px]" aria-hidden />;
}

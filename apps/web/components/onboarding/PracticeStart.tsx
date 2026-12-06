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
              className="h-12 w-full rounded-xl bg-brand-500 px-4 text-base font-semibold text-white shadow-lg shadow-brand-500/25 transition-colors duration-150 hover:bg-brand-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-400"
              data-testid="practice-button"
            >
              {onboarding.phase === "error" ? "Try again" : label}
            </button>
          )}
          {onboarding.phase !== "error" && (
            <p className="text-center text-xs leading-relaxed text-zinc-500">Free, no sign-up, nothing to install. Play money only: nothing real at stake.</p>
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
    <div className="rounded-xl border border-brand-500/30 bg-brand-500/10 p-3" role="status" aria-live="polite">
      <div className="flex items-center justify-between font-mono text-[11px] font-medium uppercase tracking-wider text-brand-400">
        <span>Getting you set up</span>
        <span className="num">Step {step} of 3</span>
      </div>
      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-brand-500/20">
        <div className="h-full rounded-full bg-brand-500 transition-all duration-500 motion-reduce:transition-none" style={{ width: `${(step / 3) * 100}%` }} />
      </div>
      {!compact && (
        <ol className="mt-3 space-y-1 text-sm text-zinc-200">
          {([1, 2, 3] as const).map((s) => (
            <li key={s} className={`flex items-center gap-2 ${s > step ? "text-zinc-500" : ""}`}>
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
    <div className="rounded-xl border border-amber-400/25 bg-amber-400/10 p-3 text-sm text-amber-100" role="alert">
      <div className="font-semibold text-amber-300">{error.title}</div>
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
      className={`text-xs text-zinc-500 underline-offset-2 transition-colors hover:text-white hover:underline ${className}`}
      title="Connect Solflare, Phantom or any Solana wallet set to devnet"
    >
      I have a Solana wallet
    </button>
  );
}

function Spinner() {
  return <span className="inline-block h-3 w-3 animate-spin rounded-full border-2 border-brand-400 border-t-transparent motion-reduce:animate-none align-[-1px]" aria-hidden />;
}

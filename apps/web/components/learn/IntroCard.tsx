"use client";

import Link from "next/link";
import { useSyncExternalStore } from "react";

const KEY = "solding:intro-dismissed";
const EVENT = "solding:intro";

function subscribe(cb: () => void) {
  window.addEventListener("storage", cb);
  window.addEventListener(EVENT, cb);
  return () => {
    window.removeEventListener("storage", cb);
    window.removeEventListener(EVENT, cb);
  };
}
function dismissed(): boolean {
  try {
    return localStorage.getItem(KEY) === "1";
  } catch {
    return true; // storage blocked: never nag
  }
}

/** First-visit card on the home page pointing to /learn. Hidden on the server (no flash for returning visitors). */
export function IntroCard() {
  const hidden = useSyncExternalStore(subscribe, dismissed, () => true);
  if (hidden) return null;
  const close = () => {
    try {
      localStorage.setItem(KEY, "1");
    } catch {}
    window.dispatchEvent(new Event(EVENT));
  };
  return (
    <div className="relative flex flex-col gap-4 rounded-2xl border border-brand-500/30 bg-brand-500/10 p-4 pr-11 sm:flex-row sm:items-center sm:p-5 sm:pr-12" data-testid="intro-card">
      <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-brand-500 font-mono text-lg font-bold text-white" aria-hidden>
        ?
      </div>
      <div className="min-w-0 flex-1 text-sm">
        <div className="font-semibold text-white">New here? Solding in one sentence:</div>
        <p className="mt-1 leading-relaxed text-zinc-300 [&_b]:font-semibold [&_b]:text-white">
          On Phoenix perps, <b>longs pay shorts funding every hour</b> (the fee that keeps a perp on price). Solding lets you lock the
          next 6 or 24 hours of it with one YES or NO. Play money, nothing to install.
        </p>
      </div>
      <Link href="/learn" onClick={close} className="inline-flex h-10 shrink-0 items-center justify-center rounded-xl bg-brand-500 px-4 text-sm font-semibold text-white transition-colors hover:bg-brand-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-400">
        How it works · 60 s
      </Link>
      <button onClick={close} aria-label="Dismiss" className="absolute right-2 top-2 grid h-8 w-8 place-items-center rounded-lg text-zinc-500 transition-colors hover:bg-surface-2 hover:text-white focus-visible:outline-2 focus-visible:outline-brand-400">
        ✕
      </button>
    </div>
  );
}

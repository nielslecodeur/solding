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
    <div className="card relative flex flex-col gap-3 border-brand-400/40 bg-brand-50/60 p-4 pr-10 sm:flex-row sm:items-center dark:bg-brand-500/10" data-testid="intro-card">
      <div className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-brand-600 text-lg font-bold text-white" aria-hidden>
        ?
      </div>
      <div className="min-w-0 flex-1 text-sm">
        <div className="font-semibold">New here? Solding in one sentence:</div>
        <p className="mt-0.5 text-zinc-600 dark:text-zinc-300">
          Traders on Solana pay each other a small hourly fee called <b>funding</b>. You bet YES or NO on whether it runs hotter than
          normal. Play money, nothing to install.
        </p>
      </div>
      <Link href="/learn" onClick={close} className="shrink-0 rounded-lg bg-brand-600 px-3 py-2 text-sm font-semibold text-white hover:bg-brand-700">
        How it works · 60 s
      </Link>
      <button onClick={close} aria-label="Dismiss" className="absolute right-2 top-2 rounded p-1 text-zinc-400 hover:bg-zinc-200/60 hover:text-zinc-700 dark:hover:bg-zinc-800 dark:hover:text-white">
        ✕
      </button>
    </div>
  );
}

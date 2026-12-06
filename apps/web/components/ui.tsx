import type { ReactNode } from "react";
import type { Venue } from "@/lib/types";
import { VENUE_LABEL } from "@/lib/constants";

// Tones keep their historical names (other pages pass them): green = YES / success (mint), red = NO (fuchsia).
const TONES = {
  zinc: "border-line-strong bg-surface-2 text-zinc-300",
  brand: "border-brand-500/30 bg-brand-500/15 text-brand-400",
  green: "border-yes/25 bg-yes/10 text-yes",
  red: "border-no-mark/30 bg-no-mark/10 text-no",
  amber: "border-amber-400/25 bg-amber-400/10 text-amber-300",
} as const;

/** Small mono pill (status, outcome, notes). */
export function Badge({ children, tone = "zinc" }: { children: ReactNode; tone?: "zinc" | "brand" | "green" | "red" | "amber" }) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 align-middle font-mono text-[11px] font-medium uppercase tracking-wider ${TONES[tone]}`}
    >
      {children}
    </span>
  );
}

const VENUE_DOT: Record<Venue, string> = { phoenix: "bg-orange-500", pacifica: "bg-sky-500", hyperliquid: "bg-teal-500" };

export function VenueTag({ venue }: { venue: Venue }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-300">
      <span className={`h-2 w-2 rounded-full ${VENUE_DOT[venue]}`} aria-hidden />
      {VENUE_LABEL[venue]}
    </span>
  );
}

/** Mono label above a tabular value. Size and color the value from the caller (e.g. a big text-mint span for money). */
export function Stat({ label, value, sub }: { label: string; value: ReactNode; sub?: ReactNode }) {
  return (
    <div className="min-w-0">
      <div className="label-mono">{label}</div>
      <div className="num mt-1.5 font-semibold tracking-tight">{value}</div>
      {sub && <div className="num mt-1 text-xs text-zinc-500">{sub}</div>}
    </div>
  );
}

export function MockNote({ children }: { children: ReactNode }) {
  return <Badge tone="amber">{children}</Badge>;
}

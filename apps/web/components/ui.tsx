import type { ReactNode } from "react";
import type { Venue } from "@/lib/types";
import { VENUE_LABEL } from "@/lib/constants";

export function Badge({ children, tone = "zinc" }: { children: ReactNode; tone?: "zinc" | "brand" | "green" | "red" | "amber" }) {
  const tones = {
    zinc: "bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300",
    brand: "bg-brand-50 text-brand-700 dark:bg-brand-500/15 dark:text-brand-400",
    green: "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300",
    red: "bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300",
    amber: "bg-amber-50 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300",
  };
  return <span className={`inline-flex items-center rounded-md px-1.5 py-0.5 text-xs font-medium ${tones[tone]}`}>{children}</span>;
}

const VENUE_DOT: Record<Venue, string> = { phoenix: "bg-orange-500", pacifica: "bg-sky-500", hyperliquid: "bg-teal-500" };

export function VenueTag({ venue }: { venue: Venue }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-600 dark:text-zinc-400">
      <span className={`h-2 w-2 rounded-full ${VENUE_DOT[venue]}`} />
      {VENUE_LABEL[venue]}
    </span>
  );
}

export function Stat({ label, value, sub }: { label: string; value: ReactNode; sub?: ReactNode }) {
  return (
    <div>
      <div className="text-xs font-medium uppercase tracking-wide text-zinc-500">{label}</div>
      <div className="num mt-1 text-xl font-semibold">{value}</div>
      {sub && <div className="num mt-0.5 text-xs text-zinc-500">{sub}</div>}
    </div>
  );
}

export function MockNote({ children }: { children: ReactNode }) {
  return <Badge tone="amber">{children}</Badge>;
}

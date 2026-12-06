// YES / NO side tag: mint for YES, fuchsia for NO, always with the word (never color alone). Anything else
// (e.g. an INVALID outcome) gets a neutral tag. Server-safe.
const TONE: Record<string, string> = {
  YES: "border-yes/40 bg-yes/10 text-yes",
  NO: "border-no/40 bg-no/10 text-no",
};

export function SideTag({ side, className = "" }: { side: "YES" | "NO" | "INVALID"; className?: string }) {
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2 py-0.5 font-mono text-[11px] font-semibold uppercase tracking-wider ${
        TONE[side] ?? "border-line-strong bg-surface-2 text-zinc-300"
      } ${className}`}
    >
      {side}
    </span>
  );
}

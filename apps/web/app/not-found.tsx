import Link from "next/link";

export default function NotFound() {
  return (
    <div className="relative overflow-hidden rounded-3xl border border-line px-6 py-20 text-center sm:py-28">
      <div aria-hidden className="dot-grid-purple mask-frame pointer-events-none absolute inset-0 opacity-60" />
      <div className="relative">
        <div className="font-mono text-[11px] font-medium uppercase tracking-[0.12em] text-zinc-500">404</div>
        <h1 className="mt-3 text-3xl font-semibold tracking-tight text-white sm:text-4xl">Market not found</h1>
        <p className="mt-3 text-zinc-400">It may have been mistyped, or not listed yet.</p>
        <Link
          href="/"
          className="mt-8 inline-flex h-11 items-center rounded-xl bg-brand-500 px-5 text-sm font-semibold text-white transition-colors hover:bg-brand-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-400"
        >
          Back to markets
        </Link>
      </div>
    </div>
  );
}

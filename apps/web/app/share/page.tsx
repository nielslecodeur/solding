// Landing page of a shared "I called it" card. Its OG / Twitter image is the card (/api/og), so the link unfurls
// on X with the picture; visitors see the card and a link to the market.
import type { Metadata } from "next";
import Link from "next/link";
import { plainQuestion } from "@/lib/format";
import { loadMarketPreview } from "@/app/api/og/preview";
import { ogQuery, parseShare, shareVerdict, socialMeta, type ShareParams } from "@/lib/share";

export const dynamic = "force-dynamic";

const FOCUS = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 focus-visible:ring-offset-2 focus-visible:ring-offset-ink";

type SP = Promise<Record<string, string | string[] | undefined>>;

/** Did the shared call win? Checked on chain (shared cache, short timeout); unknown = neutral wording. */
async function verdictOf(p: ShareParams) {
  const preview = await loadMarketPreview(p.spec.id).catch(() => undefined);
  return shareVerdict(p, preview?.view);
}

const getter = (sp: Record<string, string | string[] | undefined>) => (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : null);

// The card URL is relative: the root layout's metadataBase makes it absolute (https://solding.vercel.app by default).
export async function generateMetadata({ searchParams }: { searchParams: SP }): Promise<Metadata> {
  const p = parseShare(getter(await searchParams));
  // Broken link: the root layout's defaults and the home card (app/opengraph-image.tsx).
  if (!p) return { title: "Share", robots: { index: false } };
  const called = (await verdictOf(p)) === "called";
  const head = called ? "I called it" : "My call";
  const title = `${head} on Solding: ${plainQuestion(p.spec)}`;
  const description = `${called ? `Paid $${p.paid.toFixed(0)} for ${p.side}, collected $${p.got.toFixed(0)}.` : `Picked ${p.side} with $${p.paid.toFixed(0)}.`} Funding insurance for Phoenix perps: lock the next 6 or 24 hours with one YES or NO. Play money on Solana devnet.`;
  const images = [{ url: `/api/og?${ogQuery(p)}`, width: 1200, height: 630, alt: `${head}: ${plainQuestion(p.spec)}` }];
  return {
    title: head,
    description,
    robots: { index: false },
    ...socialMeta({ title, description, path: `/share?${ogQuery(p)}`, images }),
  };
}

export default async function SharePage({ searchParams }: { searchParams: SP }) {
  const p = parseShare(getter(await searchParams));
  if (!p)
    return (
      <div className="card mx-auto max-w-xl px-6 py-12 text-center">
        <div className="text-lg font-semibold">This share link looks broken</div>
        <Link href="/#markets" className={`mt-4 inline-block rounded font-semibold text-brand-400 hover:underline ${FOCUS}`}>
          Browse markets →
        </Link>
      </div>
    );
  const head = (await verdictOf(p)) === "called" ? "I called it" : "My call";
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <img
        src={`/api/og?${ogQuery(p)}`}
        alt={`${head}: ${plainQuestion(p.spec)}`}
        width={1200}
        height={630}
        className="w-full rounded-2xl border border-line bg-ink"
      />
      <div className="flex flex-wrap gap-3">
        <Link
          href={`/market/${encodeURIComponent(p.spec.id)}`}
          className={`inline-flex h-11 items-center rounded-xl bg-brand-500 px-5 text-sm font-semibold text-white transition-colors hover:bg-brand-600 ${FOCUS}`}
        >
          See this market
        </Link>
        <Link
          href="/#markets"
          className={`inline-flex h-11 items-center rounded-xl border border-line-strong px-5 text-sm font-semibold text-zinc-100 transition-colors hover:bg-surface-2 ${FOCUS}`}
        >
          Make your own call
        </Link>
      </div>
    </div>
  );
}

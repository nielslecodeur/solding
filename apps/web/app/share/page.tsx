// Landing page of a shared "I called it" card. Its OG / Twitter image is the card (/api/og), so the link unfurls
// on X with the picture; visitors see the card and a link to the market.
import type { Metadata } from "next";
import Link from "next/link";
import { headers } from "next/headers";
import { plainQuestion } from "@/lib/format";
import { ogQuery, parseShare } from "@/lib/share";

export const dynamic = "force-dynamic";

const FOCUS = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 focus-visible:ring-offset-2 focus-visible:ring-offset-ink";

type SP = Promise<Record<string, string | string[] | undefined>>;

const getter = (sp: Record<string, string | string[] | undefined>) => (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : null);

async function origin(): Promise<string> {
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  return `${proto}://${host}`;
}

export async function generateMetadata({ searchParams }: { searchParams: SP }): Promise<Metadata> {
  const p = parseShare(getter(await searchParams));
  if (!p) return { title: "Share" };
  const image = `${await origin()}/api/og?${ogQuery(p)}`;
  const title = `I called it on Solding: ${plainQuestion(p.spec)}`;
  const description = `Bet $${p.paid.toFixed(0)} on ${p.side}, got $${p.got.toFixed(0)} back. Yes/no bets on Solana funding, play money (devnet).`;
  return {
    title: "I called it",
    description,
    openGraph: { title, description, images: [{ url: image, width: 1200, height: 630 }] },
    twitter: { card: "summary_large_image", title, description, images: [image] },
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
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <img
        src={`/api/og?${ogQuery(p)}`}
        alt={`I called it: ${plainQuestion(p.spec)}`}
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

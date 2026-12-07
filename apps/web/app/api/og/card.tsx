// Shared pieces of every 1200x630 link-preview card (satori via next/og): tokens, fonts, frame, page and market cards.
// Used by /api/og (the "I called it" card), app/**/opengraph-image.tsx and app/market/[id]/opengraph-image.tsx.
// Look: "Solana night" (docs/DESIGN.md): black card, mint dot-matrix frame, mono metadata.
// Satori rules: every <div> with more than one child needs display:flex; no CSS variables; only glyphs Geist has.
import { ImageResponse } from "next/og";
import type { ReactNode } from "react";
import { apr, plainQuestion, strikeApr, strikePct, tickerTag, utc, windowHours, SIDE_HEDGE } from "@/lib/format";
import { previewPhase, previewStatus, SITE_HOST, yesCents } from "@/lib/share";
import type { MarketPreview } from "./preview";

export const OG_SIZE = { width: 1200, height: 630 };
export const OG_TYPE = "image/png";

// Design tokens (app/globals.css), as hex: satori can't read CSS variables.
export const INK = "#050506";
export const SURFACE = "#0e0e11";
export const MINT = "#14f195";
export const NO = "#f0abfc";
export const BRAND = "#9945ff";
export const LINE = "rgba(255,255,255,0.08)";
export const LINE_STRONG = "rgba(255,255,255,0.16)";
export const SOFT = "#d4d4d8"; // zinc-300
export const MUTED = "#a1a1aa"; // zinc-400
export const DIM = "#71717a"; // zinc-500

export const SANS = "Geist";
export const MONO = "'Geist Mono', Geist";

type OgFont = { name: string; data: ArrayBuffer; weight: 400 | 500 | 700; style: "normal" };

// Geist (regular + bold) + Geist Mono from Google Fonts (TTF when no browser user agent). Fetched once per server instance;
// on failure the card still renders with next/og's built-in font.
let fontsPromise: Promise<OgFont[]> | null = null;
export function loadFonts(): Promise<OgFont[]> {
  fontsPromise ??= (async () => {
    const css = await fetch("https://fonts.googleapis.com/css2?family=Geist:wght@400;700&family=Geist+Mono:wght@500", {
      signal: AbortSignal.timeout(2500),
    }).then((r) => (r.ok ? r.text() : Promise.reject(new Error(String(r.status)))));
    const faces = [...css.matchAll(/font-family:\s*'([^']+)';[\s\S]*?font-weight:\s*(\d+);[\s\S]*?src:\s*url\((\S+?)\)\s*format\('(?:truetype|opentype)'\)/g)];
    if (!faces.length) throw new Error("no fonts");
    return Promise.all(
      faces.map(async ([, name, weight, url]) => ({
        name,
        weight: Number(weight) as 400 | 500 | 700,
        style: "normal" as const,
        data: await fetch(url, { signal: AbortSignal.timeout(2500) }).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status))))),
      })),
    );
  })().catch(() => {
    fontsPromise = null; // retry on the next request
    return [];
  });
  return fontsPromise;
}

/** Cache policies: settled/static cards for a day at the CDN, live market cards for 5 min, fallbacks briefly. */
export const CACHE = {
  long: "public, max-age=3600, s-maxage=86400, stale-while-revalidate=86400",
  live: "public, max-age=300, s-maxage=300, stale-while-revalidate=600",
  short: "public, max-age=60, s-maxage=60",
};

/** PNG response with our fonts. An empty fonts list would drop next/og's built-in font too: only pass ours when loaded. */
export async function renderCard(node: ReactNode, cache: string = CACHE.long): Promise<ImageResponse> {
  const fonts = await loadFonts();
  return new ImageResponse(<>{node}</>, { ...OG_SIZE, ...(fonts.length ? { fonts } : {}), headers: { "cache-control": cache } });
}

/** Uppercase mono label, like .label-mono in the app. */
export function Label({ children, color = DIM, size = 18 }: { children: string; color?: string; size?: number }) {
  return <div style={{ display: "flex", fontFamily: MONO, fontSize: size, fontWeight: 500, letterSpacing: 2.5, textTransform: "uppercase", color }}>{children}</div>;
}

/** Mint dot-matrix frame, fading toward the center (.dot-grid + .mask-frame in the app). */
export function DotFrame() {
  return (
    <div
      style={{
        position: "absolute",
        top: 0,
        left: 0,
        width: 1200,
        height: 630,
        display: "flex",
        backgroundImage: "radial-gradient(circle at 6px 6px, rgba(20,241,149,0.6) 18%, transparent 26%)",
        backgroundSize: "12px 12px",
        maskImage: "radial-gradient(ellipse at center, transparent 40%, black 75%)",
      }}
    />
  );
}

// The favicon (app/icon.svg): purple tile with a funding curve over a dashed strike line.
const MARK = `data:image/svg+xml;utf8,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="8" fill="#6a3ee9"/><path d="M5 20 C 10 20, 11 9, 16 9 S 22 20, 27 20" fill="none" stroke="white" stroke-width="2.5" stroke-linecap="round"/><path d="M5 15 H27" stroke="white" stroke-opacity="0.45" stroke-width="1.5" stroke-dasharray="2 2.5"/></svg>',
)}`;

export function Wordmark() {
  return (
    <div style={{ display: "flex", alignItems: "center" }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={MARK} width={42} height={42} alt="" />
      <div style={{ display: "flex", marginLeft: 14, fontSize: 31, fontWeight: 700, letterSpacing: -0.5 }}>Solding</div>
    </div>
  );
}

/** Black card inside the dot frame: wordmark + `right` on top, children below, spread vertically. */
export function Frame({ right, children }: { right?: ReactNode; children: ReactNode }) {
  return (
    <div style={{ width: "100%", height: "100%", display: "flex", background: INK, color: "white", fontFamily: SANS }}>
      <DotFrame />
      <div
        style={{
          position: "absolute",
          top: 36,
          left: 36,
          width: 1128,
          height: 558,
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: "40px 52px",
          background: INK,
          border: `1px solid ${LINE}`,
          borderRadius: 28,
        }}
      >
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <Wordmark />
          {right ?? <Label size={17}>devnet · play money</Label>}
        </div>
        {children}
      </div>
    </div>
  );
}

function Pill({ children, color, dot }: { children: string; color: string; dot?: boolean }) {
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        padding: "5px 14px",
        borderRadius: 999,
        border: `1px solid ${LINE_STRONG}`,
        background: SURFACE,
        color,
        fontFamily: MONO,
        fontSize: 17,
        fontWeight: 500,
        letterSpacing: 2,
        textTransform: "uppercase",
      }}
    >
      {dot && <div style={{ display: "flex", width: 9, height: 9, borderRadius: 999, background: color, marginRight: 10 }} />}
      {children}
    </div>
  );
}

/** Bottom row: thin divider, content left, site host right. */
function Bottom({ children, host = true }: { children: ReactNode; host?: boolean }) {
  return (
    <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", borderTop: `1px solid ${LINE}`, paddingTop: 24 }}>
      <div style={{ display: "flex", alignItems: "flex-end" }}>{children}</div>
      {host && <Label size={16}>{SITE_HOST}</Label>}
    </div>
  );
}

function Stat({ label, value, color = "white", sub, ml = 0 }: { label: string; value: string; color?: string; sub?: string; ml?: number }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", marginLeft: ml }}>
      <Label size={16}>{label}</Label>
      <div style={{ display: "flex", marginTop: 10, fontSize: 52, fontWeight: 700, letterSpacing: -1.5, lineHeight: 1, color }}>{value}</div>
      <div style={{ display: "flex", marginTop: 10, fontSize: 21, color: MUTED }}>{sub ?? " "}</div>
    </div>
  );
}

// ---------- static page cards ----------

export interface PageCardProps {
  kicker: string;
  /** Two lines: the second one in mint. */
  title: [string, string];
  sub: string;
}

export function PageCard({ kicker, title, sub }: PageCardProps) {
  return (
    <Frame>
      <div style={{ display: "flex", flexDirection: "column" }}>
        <div style={{ display: "flex", alignItems: "center" }}>
          <div style={{ display: "flex", width: 10, height: 10, borderRadius: 999, background: "#f97316", marginRight: 12 }} />
          <Label color={SOFT}>{kicker}</Label>
        </div>
        <div style={{ display: "flex", flexDirection: "column", marginTop: 18, fontSize: 84, fontWeight: 700, letterSpacing: -3.5, lineHeight: 1.02 }}>
          <div style={{ display: "flex" }}>{title[0]}</div>
          <div style={{ display: "flex", color: MINT }}>{title[1]}</div>
        </div>
        <div style={{ display: "flex", marginTop: 22, fontSize: 28, lineHeight: 1.35, color: MUTED, maxWidth: 960 }}>{sub}</div>
      </div>
      <Bottom>
        <Pill color={MINT}>{`YES · ${SIDE_HEDGE.yes}`}</Pill>
        <div style={{ display: "flex", marginLeft: 14 }}>
          <Pill color={NO}>{`NO · ${SIDE_HEDGE.no}`}</Pill>
        </div>
      </Bottom>
    </Frame>
  );
}

/** Home card, also the fallback for any unknown market or broken link. */
export const HOME_CARD: PageCardProps = {
  kicker: "Funding insurance for Phoenix perps",
  title: ["Funding moves.", "Your PnL shouldn't."],
  sub: "Longs pay shorts every hour. Lock the next 6 or 24 hours of SOL-PERP, BTC-PERP or ETH-PERP funding with one YES or NO.",
};

export const pageImage = (p: PageCardProps) => renderCard(<PageCard {...p} />, CACHE.long);

// ---------- market card ----------

export function MarketCard({ p }: { p: MarketPreview }) {
  const { spec: s, view: m, now } = p;
  const phase = previewPhase(s, m, now);
  const status = previewStatus(s, m, now);
  const r = phase === "settled" ? m!.resolution! : null;
  const yes = m ? yesCents(m.yesPrice) : null;
  const strike = strikeApr(s.strikeApr);

  let bottom: ReactNode;
  if (r) {
    const won = r.outcome === "YES" ? "YES" : "NO";
    bottom = (
      <>
        <Stat label="Result" value={`Settled ${won}`} color={won === "YES" ? MINT : NO} sub={`${r.sampleCount} of ${windowHours(s)} hourly prints`} />
        {r.insufficientData ? (
          <Stat ml={64} label="Funding data" value="Under 80%" sub="of hourly prints" />
        ) : (
          <Stat ml={64} label="Funding averaged" value={apr(r.twapApr)} sub={`vs ${strike}`} />
        )}
      </>
    );
  } else {
    const funding =
      p.fundingApr !== null ? (
        <Stat
          ml={yes !== null ? 64 : 0}
          label="Phoenix funding now"
          value={apr(p.fundingApr)}
          sub={`${p.fundingApr > s.strikeApr ? "above" : p.fundingApr < s.strikeApr ? "below" : "at"} the ${strikePct(s.strikeApr)} strike`}
        />
      ) : null;
    bottom = (
      <>
        {yes !== null ? (
          <>
            <Stat label={phase === "open" ? `YES · ${SIDE_HEDGE.yes}` : "YES · last price"} value={`${yes}¢`} color={MINT} sub="per $1 payout" />
            <Stat ml={56} label={phase === "open" ? `NO · ${SIDE_HEDGE.no}` : "NO · last price"} value={`${100 - yes}¢`} color={NO} sub="per $1 payout" />
          </>
        ) : null}
        {funding ?? (yes === null ? <Stat label="Strike" value={strike} sub="odds live on Solding" /> : null)}
      </>
    );
  }

  return (
    <Frame>
      <div style={{ display: "flex", flexDirection: "column" }}>
        <div style={{ display: "flex", alignItems: "center" }}>
          <Pill color={phase === "open" ? MINT : SOFT} dot={phase === "open"}>
            {status}
          </Pill>
          <div style={{ display: "flex", marginLeft: 18 }}>
            <Label color={MUTED}>{tickerTag(s)}</Label>
          </div>
        </div>
        <div style={{ display: "flex", marginTop: 22, fontSize: 50, fontWeight: 700, letterSpacing: -1.5, lineHeight: 1.12, maxWidth: 1020, textWrap: "balance" }}>{plainQuestion(s)}</div>
        <div style={{ display: "flex", marginTop: 16 }}>
          <Label size={17}>{`${utc(s.windowStart, false)} → ${utc(s.windowEnd)} · strike ${strike}`}</Label>
        </div>
      </div>
      <Bottom host={false}>{bottom}</Bottom>
    </Frame>
  );
}

export function marketImage(p: MarketPreview | null) {
  if (!p) return renderCard(<PageCard {...HOME_CARD} />, CACHE.short);
  const cache = previewPhase(p.spec, p.view, p.now) === "settled" ? CACHE.long : p.view ? CACHE.live : CACHE.short;
  return renderCard(<MarketCard p={p} />, cache);
}

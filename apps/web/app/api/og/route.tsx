// "I called it" share card (1200x630 PNG) for a won bet: /api/og?m=<specId>&side=YES&paid=20&got=57.7
// No RPC: the question comes from the spec id (deterministic lineup), the amounts from the link.
// Look: "Solana night" (docs/DESIGN.md): black card, mint dot-matrix frame, mono metadata.
import { ImageResponse } from "next/og";
import { plainQuestion, utc } from "@/lib/format";
import { sideMeans } from "@/lib/positions";
import { parseShare } from "@/lib/share";

const fmt = (x: number) => `$${x.toLocaleString("en-US", { minimumFractionDigits: x < 100 ? 2 : 0, maximumFractionDigits: x < 100 ? 2 : 0 })}`;

// Design tokens (app/globals.css), as hex: satori can't read CSS variables.
const INK = "#050506";
const MINT = "#14f195";
const NO = "#f0abfc";
const BRAND = "#9945ff";
const LINE = "rgba(255,255,255,0.08)";
const MUTED = "#a1a1aa"; // zinc-400
const DIM = "#71717a"; // zinc-500

type OgFont = { name: string; data: ArrayBuffer; weight: 400 | 500 | 700; style: "normal" };

// Geist (regular + bold) + Geist Mono from Google Fonts (TTF when no browser user agent). Fetched once per server instance;
// on failure the card still renders with the built-in Geist regular.
let fontsPromise: Promise<OgFont[]> | null = null;
function loadFonts(): Promise<OgFont[]> {
  fontsPromise ??= (async () => {
    const css = await fetch("https://fonts.googleapis.com/css2?family=Geist:wght@400;700&family=Geist+Mono:wght@500", {
      signal: AbortSignal.timeout(2500),
    }).then((r) => (r.ok ? r.text() : Promise.reject(new Error(String(r.status)))));
    const faces = [...css.matchAll(/font-family:\s*'([^']+)';[\s\S]*?font-weight:\s*(\d+);[\s\S]*?src:\s*url\((\S+?)\)\s*format\('(?:truetype|opentype)'\)/g)];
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

const SANS = "Geist";
const MONO = "'Geist Mono', Geist";

/** Uppercase mono label, like .label-mono in the app. */
function Label({ children }: { children: string }) {
  return <div style={{ display: "flex", fontFamily: MONO, fontSize: 18, fontWeight: 500, letterSpacing: 2.5, textTransform: "uppercase", color: DIM }}>{children}</div>;
}

/** Mint dot-matrix frame, fading toward the center (.dot-grid + .mask-frame in the app). */
function DotFrame() {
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

export async function GET(req: Request) {
  const sp = new URL(req.url).searchParams;
  const p = parseShare((k) => sp.get(k));
  const fonts = await loadFonts();
  // An empty fonts list would drop next/og's built-in font too: only pass ours when they loaded.
  const opts = { width: 1200, height: 630, ...(fonts.length ? { fonts } : {}) };

  if (!p)
    return new ImageResponse(
      (
        <div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center", background: INK, color: "white", fontFamily: SANS }}>
          <DotFrame />
          <div style={{ display: "flex", fontSize: 60, fontWeight: 700, letterSpacing: -1.5 }}>Solding: bet on where funding goes</div>
        </div>
      ),
      opts,
    );

  const s = p.spec;
  const gain = p.paid > 0 ? Math.round(((p.got - p.paid) / p.paid) * 100) : null;
  const sideColor = p.side === "YES" ? MINT : NO;
  return new ImageResponse(
    (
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
          {/* top: brand + window */}
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            <div style={{ display: "flex", alignItems: "center" }}>
              <div style={{ width: 40, height: 40, borderRadius: 10, background: BRAND, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 24, fontWeight: 700 }}>
                S
              </div>
              <div style={{ display: "flex", marginLeft: 14, fontSize: 30, fontWeight: 700, letterSpacing: -0.5 }}>Solding</div>
            </div>
            <div style={{ display: "flex", fontFamily: MONO, fontSize: 19, fontWeight: 500, letterSpacing: 1, color: DIM }}>
              {`${utc(s.windowStart, false)} → ${utc(s.windowEnd)}`}
            </div>
          </div>

          {/* middle: headline + question + call */}
          <div style={{ display: "flex", flexDirection: "column" }}>
            <div style={{ display: "flex", fontSize: 112, fontWeight: 700, letterSpacing: -4.5, lineHeight: 1 }}>I called it.</div>
            <div style={{ display: "flex", marginTop: 20, fontSize: 34, lineHeight: 1.25, color: "#d4d4d8", maxWidth: 1000 }}>{plainQuestion(s)}</div>
            <div style={{ display: "flex", alignItems: "center", marginTop: 20 }}>
              <Label>My call</Label>
              <div
                style={{
                  display: "flex",
                  marginLeft: 16,
                  padding: "3px 14px",
                  borderRadius: 999,
                  border: `1px solid ${sideColor}`,
                  color: sideColor,
                  fontFamily: MONO,
                  fontSize: 22,
                  fontWeight: 500,
                  letterSpacing: 2,
                }}
              >
                {p.side}
              </div>
              <div style={{ display: "flex", marginLeft: 14, fontSize: 26, color: MUTED }}>{`${s.asset} ${sideMeans(p.side, s.strikeApr)}`}</div>
            </div>
          </div>

          {/* bottom: amounts */}
          <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", borderTop: `1px solid ${LINE}`, paddingTop: 24 }}>
            <div style={{ display: "flex", alignItems: "flex-end" }}>
              <div style={{ display: "flex", flexDirection: "column" }}>
                <Label>Bet</Label>
                <div style={{ display: "flex", marginTop: 6, fontSize: 48, fontWeight: 700, letterSpacing: -1, lineHeight: 1 }}>{fmt(p.paid)}</div>
              </div>
              <div style={{ display: "flex", flexDirection: "column", marginLeft: 56 }}>
                <Label>Got back</Label>
                <div style={{ display: "flex", marginTop: 6, fontSize: 48, fontWeight: 700, letterSpacing: -1, lineHeight: 1, color: MINT }}>{fmt(p.got)}</div>
              </div>
              {gain !== null && gain > 0 && (
                <div
                  style={{
                    display: "flex",
                    marginLeft: 24,
                    marginBottom: 4,
                    padding: "4px 14px",
                    borderRadius: 999,
                    background: "rgba(20,241,149,0.15)",
                    color: MINT,
                    fontFamily: MONO,
                    fontSize: 26,
                    fontWeight: 500,
                  }}
                >
                  {`+${gain}%`}
                </div>
              )}
            </div>
            <div style={{ display: "flex", fontFamily: MONO, fontSize: 17, fontWeight: 500, letterSpacing: 2.5, textTransform: "uppercase", color: DIM }}>
              play money · Solana devnet
            </div>
          </div>
        </div>
      </div>
    ),
    { ...opts, headers: { "cache-control": "public, max-age=3600, s-maxage=86400" } },
  );
}

// "I called it" share card (1200x630 PNG) for a won bet: /api/og?m=<specId>&side=YES&paid=20&got=57.7
// No RPC: the question comes from the spec id (deterministic lineup), the amounts from the link.
import { ImageResponse } from "next/og";
import { plainQuestion, utc } from "@/lib/format";
import { sideMeans } from "@/lib/positions";
import { parseShare } from "@/lib/share";

const fmt = (x: number) => `$${x.toLocaleString("en-US", { minimumFractionDigits: x < 100 ? 2 : 0, maximumFractionDigits: x < 100 ? 2 : 0 })}`;

export async function GET(req: Request) {
  const sp = new URL(req.url).searchParams;
  const p = parseShare((k) => sp.get(k));
  if (!p)
    return new ImageResponse(
      (
        <div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center", background: "#09090b", color: "white", fontSize: 60 }}>
          Solding: bet on where funding goes
        </div>
      ),
      { width: 1200, height: 630 },
    );
  const s = p.spec;
  const gain = p.paid > 0 ? Math.round(((p.got - p.paid) / p.paid) * 100) : null;
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: "56px 64px",
          background: "linear-gradient(135deg, #1e1240 0%, #09090b 60%)",
          color: "white",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <div style={{ display: "flex", alignItems: "center" }}>
            <div
              style={{ width: 48, height: 48, borderRadius: 12, background: "#6a3ee9", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 30, fontWeight: 700 }}
            >
              S
            </div>
            <div style={{ display: "flex", marginLeft: 16, fontSize: 34, fontWeight: 700 }}>Solding</div>
          </div>
          <div style={{ display: "flex", fontSize: 22, color: "#a1a1aa" }}>{`${utc(s.windowStart, false)} to ${utc(s.windowEnd)}`}</div>
        </div>

        <div style={{ display: "flex", flexDirection: "column" }}>
          <div style={{ display: "flex", fontSize: 104, fontWeight: 800, letterSpacing: -3, color: "#34d399" }}>I called it.</div>
          <div style={{ display: "flex", marginTop: 12, fontSize: 40, lineHeight: 1.25, color: "#e4e4e7", maxWidth: 1050 }}>{plainQuestion(s)}</div>
          <div style={{ display: "flex", marginTop: 18, fontSize: 30, color: "#a1a1aa" }}>{`My call: ${p.side}, ${s.asset} ${sideMeans(p.side, s.strikeApr)}.`}</div>
        </div>

        <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between" }}>
          <div style={{ display: "flex", alignItems: "center", fontSize: 44 }}>
            <span style={{ color: "#a1a1aa" }}>Bet</span>
            <span style={{ marginLeft: 14, fontWeight: 700 }}>{fmt(p.paid)}</span>
            <span style={{ marginLeft: 14, color: "#a1a1aa" }}>got back</span>
            <span style={{ marginLeft: 14, fontWeight: 700, color: "#34d399" }}>{fmt(p.got)}</span>
            {gain !== null && gain > 0 && (
              <span style={{ marginLeft: 20, padding: "4px 16px", borderRadius: 999, background: "rgba(52,211,153,0.15)", color: "#34d399", fontSize: 34 }}>
                {`+${gain}%`}
              </span>
            )}
          </div>
          <div style={{ display: "flex", fontSize: 22, color: "#71717a" }}>play money, Solana devnet</div>
        </div>
      </div>
    ),
    { width: 1200, height: 630, headers: { "cache-control": "public, max-age=3600, s-maxage=86400" } },
  );
}

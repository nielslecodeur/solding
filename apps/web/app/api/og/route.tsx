// "I called it" share card (1200x630 PNG) for a won call: /api/og?m=<specId>&side=YES&paid=20&got=57.7
// The question comes from the spec id (deterministic lineup), the amounts from the link (bounds-checked by
// parseShare). One short chain read (shared cache) checks the call: only a market that settled on the shared side
// gets "I called it" + the amount collected; anything else gets a neutral "My call" card (never a fake win).
// A missing or broken link renders the generic Solding card (never an error). Shared pieces: ./card.tsx.
import { plainQuestion, utc } from "@/lib/format";
import { sideMeans } from "@/lib/positions";
import { parseShare, settledLine, shareVerdict } from "@/lib/share";
import { CACHE, DIM, Frame, HOME_CARD, Label, LINE, MINT, MONO, MUTED, NO, PageCard, renderCard } from "./card";
import { loadMarketPreview } from "./preview";

const fmt = (x: number) => `$${x.toLocaleString("en-US", { minimumFractionDigits: x < 100 ? 2 : 0, maximumFractionDigits: x < 100 ? 2 : 0 })}`;

export async function GET(req: Request) {
  const sp = new URL(req.url).searchParams;
  const p = parseShare((k) => sp.get(k));
  if (!p) return renderCard(<PageCard {...HOME_CARD} />, CACHE.long);

  const preview = await loadMarketPreview(p.spec.id).catch(() => undefined);
  if (preview === null) return renderCard(<PageCard {...HOME_CARD} />, CACHE.long); // the chain says: no such market
  const view = preview?.view ?? null;
  const called = shareVerdict(p, view) === "called";
  const settled = view?.status === "resolved" && view.resolution ? settledLine(view, p.spec.strikeApr) : null;
  // Unknown (chain read timed out) or not settled yet: cache briefly so the card catches up with the result.
  const cache = settled ? CACHE.long : CACHE.short;

  const s = p.spec;
  const gain = called && p.paid > 0 ? Math.round(((p.got - p.paid) / p.paid) * 100) : null;
  const sideColor = p.side === "YES" ? MINT : NO;
  return renderCard(
    <Frame right={<div style={{ display: "flex", fontFamily: MONO, fontSize: 19, fontWeight: 500, letterSpacing: 1, color: DIM }}>{`${utc(s.windowStart, false)} → ${utc(s.windowEnd)}`}</div>}>
      {/* middle: headline + question + call */}
      <div style={{ display: "flex", flexDirection: "column" }}>
        <div style={{ display: "flex", fontSize: 112, fontWeight: 700, letterSpacing: -4.5, lineHeight: 1 }}>{called ? "I called it." : "My call."}</div>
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
            <Label>Paid</Label>
            <div style={{ display: "flex", marginTop: 6, fontSize: 48, fontWeight: 700, letterSpacing: -1, lineHeight: 1 }}>{fmt(p.paid)}</div>
          </div>
          {called ? (
            <div style={{ display: "flex", flexDirection: "column", marginLeft: 56 }}>
              <Label>Collected</Label>
              <div style={{ display: "flex", marginTop: 6, fontSize: 48, fontWeight: 700, letterSpacing: -1, lineHeight: 1, color: MINT }}>{fmt(p.got)}</div>
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", marginLeft: 48, maxWidth: 440 }}>
              <Label>Result</Label>
              <div style={{ display: "flex", marginTop: 10, fontSize: 26, lineHeight: 1.2, color: MUTED }}>{settled ?? "Not settled yet"}</div>
            </div>
          )}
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
        <div style={{ display: "flex", flexShrink: 0, marginLeft: 16 }}>
          <Label size={17}>play money · Solana devnet</Label>
        </div>
      </div>
    </Frame>,
    cache,
  );
}

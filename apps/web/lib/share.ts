// "I called it" share card parameters (server: OG image route + share page). The numbers come from the URL (the
// player's own claim, play money); the market comes from the spec id, so the question text is always ours.
import { specFromId, isTestSpec, type LineupSpec } from "./lineup";
import type { Side } from "./positions";

export interface ShareParams {
  spec: LineupSpec;
  side: Side;
  paid: number;
  got: number;
}

const num = (v: string | null | undefined) => {
  const n = Number(v);
  return v != null && v !== "" && Number.isFinite(n) && n >= 0 && n < 1e7 ? Math.round(n * 100) / 100 : null;
};

export function parseShare(get: (k: string) => string | null | undefined): ShareParams | null {
  const id = get("m");
  const spec = id ? specFromId(id) : null;
  const side = get("side");
  const paid = num(get("paid"));
  const got = num(get("got"));
  if (!spec || (isTestSpec(spec.id) && process.env.SHOW_TEST_MARKETS !== "1")) return null;
  if ((side !== "YES" && side !== "NO") || paid === null || got === null) return null;
  return { spec, side, paid, got };
}

export function ogQuery(p: ShareParams): string {
  return new URLSearchParams({ m: p.spec.id, side: p.side, paid: p.paid.toFixed(2), got: p.got.toFixed(2) }).toString();
}

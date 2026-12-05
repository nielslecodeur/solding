// REAL DataSource (server-only). Works on Vercel without local files:
//   markets      : pm-AMM accounts whose authority is the keeper (1 getProgramAccounts), spec matched by
//                  regenerating the keeper's deterministic lineup (lib/lineup.ts) and comparing market ids
//   prices       : pm-AMM curve state rescaled to now (Spark helper)
//   volume       : incremental scan of the keeper's mUSDC account (every swap pays it the 1 % creator fee)
//   funding      : venue public APIs (Phoenix for markets; Hyperliquid + Pacifica for comparison), cached
//   resolutions  : samples recomputed from the Phoenix API with the same canonical JSON as packages/funding;
//                  resolution tx + memo found in the keeper's recent signatures
import type { DataSource, LatestRate, MarketFilter, MarketView, ResolutionView } from "./data";
import type { Asset, FundingSample, Venue } from "./types";
import { ASSETS, VENUES } from "./constants";
import { matchesFilter } from "./filter";
import { isTestSpec, specFromId, specFromName, specsBetween, type LineupSpec } from "./lineup";
import type { ChainMarket } from "./pmamm";
import { ADAPTERS } from "./funding/adapters";
import { computeResolutionDetailed, MIN_COVERAGE, type ResolutionDetail } from "./funding/core";
import { cached } from "./server/cache";
import { keeperMarkets, keeperMemos, marketFlows, marketIdFor, type ResolutionMemo } from "./server/chain";

const H = 3600;
const DAY = 24 * H;
const nowSec = () => Math.floor(Date.now() / 1000);
/** Keeper resolves no earlier than windowEnd + 5 min. */
const RESOLVE_DELAY = 5 * 60;
/** The keeper's self-test markets (ids "TEST-…", 1 h windows) are hidden unless this is set. */
const SHOW_TEST = process.env.SHOW_TEST_MARKETS === "1";

// ---------- funding ----------

const HISTORY_DAYS = 15;

/** Last HISTORY_DAYS of settled samples for one venue/asset, cached 5 min (1-2 venue calls). */
function recentHistory(venue: Venue, asset: Asset): Promise<{ from: number; samples: FundingSample[] }> {
  return cached(`hist:${venue}:${asset}`, 5 * 60_000, async () => {
    const now = nowSec();
    const from = Math.floor(now / H) * H - HISTORY_DAYS * DAY;
    const samples = await ADAPTERS[venue].fetchSettled(asset, from, now);
    return { from, samples: dedupeSort(samples) };
  });
}

function dedupeSort(samples: FundingSample[]): FundingSample[] {
  const m = new Map<number, FundingSample>();
  for (const s of samples) m.set(s.ts, s);
  return [...m.values()].sort((a, b) => a.ts - b.ts);
}

/** Settled samples with fromTs <= ts < toTs. */
async function settled(venue: Venue, asset: Asset, fromTs: number, toTs: number): Promise<FundingSample[]> {
  // Pacifica history has no time filter (cursor from newest): only the cached recent window is used for it.
  const hist = await recentHistory(venue, asset);
  if (fromTs >= hist.from || venue === "pacifica") return hist.samples.filter((s) => s.ts >= fromTs && s.ts < toTs);
  const ttl = toTs < nowSec() - 2 * H ? 3600_000 : 5 * 60_000;
  return cached(`settled:${venue}:${asset}:${fromTs}:${toTs}`, ttl, async () =>
    dedupeSort(await ADAPTERS[venue].fetchSettled(asset, fromTs, toTs)).filter((s) => s.ts >= fromTs && s.ts < toTs),
  );
}

function predicted(venue: Venue, asset: Asset): Promise<FundingSample> {
  return cached(`pred:${venue}:${asset}`, 60_000, () => ADAPTERS[venue].fetchPredicted(asset));
}

// ---------- specs ----------

/** marketId -> spec for the keeper lineup around now (cached 10 min; ~200 sha256). */
function lineupIndex(): Promise<Map<number, LineupSpec>> {
  return cached("lineup", 10 * 60_000, async () => {
    const now = nowSec();
    const idx = new Map<number, LineupSpec>();
    for (const s of specsBetween(now - 21 * DAY, now + 3 * DAY)) idx.set(marketIdFor(s.id), s);
    return idx;
  });
}

async function specFor(cm: ChainMarket): Promise<LineupSpec | null> {
  const hit = (await lineupIndex()).get(cm.marketId);
  if (hit) return hit;
  const byName = specFromName(cm.name, cm.endTs);
  return byName && marketIdFor(byName.id) === cm.marketId ? byName : null;
}

// ---------- resolutions ----------

/** Recompute the resolution from the venue API exactly as the keeper does (immutable once the window settled). */
function recompute(spec: LineupSpec): Promise<ResolutionDetail> {
  return cached(`recompute:${spec.id}`, 6 * 3600_000, async () => {
    const samples = await settled(spec.venue, spec.asset, spec.windowStart, spec.windowEnd);
    return computeResolutionDetailed(samples, spec);
  });
}

async function resolutionFor(spec: LineupSpec, cm: ChainMarket, memo: ResolutionMemo | undefined): Promise<ResolutionView> {
  let detail: ResolutionDetail | null = null;
  try {
    detail = await recompute(spec);
  } catch {
    detail = null; // venue API down: fall back to the memo
  }
  const outcome = cm.winner ?? memo?.outcome ?? (detail ? (detail.resolution.outcome === "YES" ? "YES" : "NO") : "NO");
  return {
    marketId: spec.id,
    twapApr: detail?.resolution.twapApr ?? memo?.twapApr ?? 0,
    sampleCount: detail?.resolution.sampleCount ?? 0,
    outcome,
    samplesSha256: detail?.resolution.samplesSha256 ?? memo?.samplesSha256 ?? "",
    resolvedAt: memo?.blockTime ?? null,
    txSignature: memo?.signature ?? null,
    memo: memo?.raw ?? null,
    memoSha256: memo?.samplesSha256 ?? null,
    hashMatchesMemo: detail && memo ? detail.resolution.samplesSha256 === memo.samplesSha256 : null,
    coverage: detail?.coverage ?? null,
    insufficientData: detail ? detail.coverage < MIN_COVERAGE || detail.used.length === 0 : false,
    recomputed: !!detail,
    mock: false,
  };
}

// ---------- markets ----------

async function buildViews(): Promise<MarketView[]> {
  const chain = await keeperMarkets();
  const matched = (await Promise.all(chain.map(async (cm) => [cm, await specFor(cm)] as const))).filter(
    (x): x is readonly [ChainMarket, LineupSpec] => x[1] !== null && (SHOW_TEST || !isTestSpec(x[1].id)),
  );
  const [flows, memos] = await Promise.all([
    marketFlows(matched.map(([cm]) => cm.address)).catch(() => new Map()),
    matched.some(([cm]) => cm.resolved) ? keeperMemos().catch(() => new Map<string, ResolutionMemo>()) : new Map<string, ResolutionMemo>(),
  ]);
  const now = nowSec();
  return Promise.all(
    matched.map(async ([cm, spec]) => {
      const f = flows.get(cm.address);
      const status: MarketView["status"] = cm.resolved ? "resolved" : now < cm.endTs ? "open" : "closed";
      return {
        spec: stripSpec(spec),
        windowHours: Math.round((spec.windowEnd - spec.windowStart) / H),
        status,
        tradingEndsAt: cm.endTs,
        yesPrice: cm.yesPrice,
        volumeUsdc: f?.volumeUsdc ?? 0,
        trades: f?.trades ?? 0,
        liquidityUsdc: cm.lpShares,
        pmAmmAddress: cm.address,
        pmAmmMarketId: cm.marketId,
        resolution: cm.resolved ? await resolutionFor(spec, cm, memos.get(spec.id)) : null,
      } satisfies MarketView;
    }),
  );
}

/** Plain FundingMarketSpec (drop lineup-only fields before sending to the client). */
function stripSpec(s: LineupSpec) {
  return { id: s.id, venue: s.venue, asset: s.asset, strikeApr: s.strikeApr, windowStart: s.windowStart, windowEnd: s.windowEnd, question: s.question };
}

function sortMarkets(list: MarketView[]): MarketView[] {
  const rank = { open: 0, closed: 1, resolved: 2 } as const;
  return list.sort(
    (a, b) =>
      rank[a.status] - rank[b.status] ||
      (a.status === "resolved" ? b.spec.windowEnd - a.spec.windowEnd : a.spec.windowStart - b.spec.windowStart) ||
      a.spec.id.localeCompare(b.spec.id),
  );
}

export const realData: DataSource = {
  async listMarkets(filter: MarketFilter = {}) {
    return sortMarkets((await buildViews()).filter((m) => matchesFilter(m, filter)));
  },

  async getMarket(id) {
    const spec = specFromId(id);
    if (!spec || (!SHOW_TEST && isTestSpec(spec.id))) return null;
    const mid = marketIdFor(spec.id);
    const views = await buildViews();
    return views.find((v) => v.pmAmmMarketId === mid) ?? null;
  },

  async getFundingSeries(venue, asset, fromTs, toTs) {
    const out = await settled(venue, asset, fromTs, toTs);
    if (toTs > nowSec()) {
      try {
        out.push(await predicted(venue, asset));
      } catch {
        /* predicted is display-only */
      }
    }
    return out;
  },

  async getResolution(id) {
    return (await realData.getMarket(id))?.resolution ?? null;
  },

  async getLatestRates() {
    return cached("latestRates", 60_000, async () => {
      const now = nowSec();
      const rows = await Promise.allSettled(
        ASSETS.flatMap((asset) =>
          VENUES.map(async (venue): Promise<LatestRate> => {
            const [cur, hist] = await Promise.all([predicted(venue, asset), recentHistory(venue, asset)]);
            const last24 = hist.samples.filter((s) => s.ts <= now).slice(-24);
            return {
              venue,
              asset,
              market: cur.market,
              ts: cur.ts,
              apr: cur.apr,
              avg24hApr: last24.reduce((a, x) => a + x.apr, 0) / Math.max(last24.length, 1),
              kind: cur.kind,
            };
          }),
        ),
      );
      return rows.flatMap((r) => (r.status === "fulfilled" ? [r.value] : []));
    });
  },

  async getResolutionSamples(id) {
    const spec = specFromId(id);
    if (!spec || nowSec() < spec.windowEnd + RESOLVE_DELAY) return null;
    return (await recompute(spec)).used;
  },
};

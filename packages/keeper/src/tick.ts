// One idempotent keeper pass. Every step is check-then-act against the chain, so a rerun (or a crash halfway)
// never creates, resolves or redeems twice. Order inside a tick:
//   1. read: keeper balances, all keeper markets (1 getProgramAccounts), 30 d of Phoenix funding per asset
//   2. resolve markets past windowEnd + 5 min (resolve_market + memo in one tx, artifacts in data/resolutions/)
//   3. recycle: after endTs (= windowStart) claim LP residuals and burn YES+NO pairs back to mUSDC
//   4. redeem: after resolution claim the rest (winning tokens) back to mUSDC
//   5. faucet top-up if the creations due now cannot be paid (within the faucet limits)
//   6. create due markets (deterministic id from the spec: an existing market is skipped)
//   7. write data/state.json for the web app

import { join } from "node:path";
import {
  ADAPTERS,
  appendSamples,
  computeResolutionDetailed,
  readSamples,
  type Asset,
  type FundingMarketSpec,
  type FundingSample,
} from "../../funding/src/index.ts";
import { DEVNET, claimFaucet } from "../../pmamm/src/client.ts";
import { CONFIG, DATA_DIR, LOG_DIR } from "./config.ts";
import {
  claimResiduals,
  claimWinnings,
  errMsg,
  keeper,
  listKeeperMarkets,
  redactUrl,
  redeemPairs,
  resolveWithMemo,
  rpcUrl,
  web3,
  withRetry,
  type Keeper,
  type MarketView,
  type Side,
} from "./chain.ts";
import { seedPriceFor, type SeedPrice } from "./seed.ts";
import { isoMin, specFromId, specsBetween, type PlannedSpec } from "./specs.ts";
import { acquireLock, iso, log, nowSec, readJson, writeFileAtomic, writeJson } from "./util.ts";

// ---------------------------------------------------------------------------------------------------------------
// Persistent records (data/markets.json). The chain is the source of truth; this adds what the chain can't hold
// (spec, seed basis, tx signatures, resolution numbers).

export interface ResolutionRecord {
  outcome: "YES" | "NO" | "INVALID";
  onchainOutcome: Side;
  twapApr: number;
  sampleCount: number;
  expectedSamples: number;
  coverage: number;
  samplesSha256: string;
  source: "api" | "archive";
  memo: string;
  computedAt: number;
}

export interface MarketRecord {
  id: string;
  series: string;
  spec: FundingMarketSpec;
  endTs: number;
  marketId: number;
  address: string;
  appUrl: string;
  seed?: { usdc: number; priceBps: number; pEmp: number | null; basis: string };
  createdAt?: number;
  createTx?: string;
  resolution?: ResolutionRecord;
  resolveTx?: string;
  resolvedAt?: number;
  txs?: { step: string; sig: string; at: number; amount?: number }[];
  recycledAt?: number;
  redeemedAt?: number;
  lastError?: { at: number; step: string; msg: string };
}

interface Registry {
  version: 1;
  keeper: string;
  markets: Record<string, MarketRecord>;
}

interface FaucetLog {
  note: string;
  claims: { at: number; wallet: string; by: string; ok: boolean; signature?: string; amount?: number; error?: string; retryAfterAt?: number }[];
}

const REGISTRY = join(DATA_DIR, "markets.json");
const STATE = join(DATA_DIR, "state.json");
const FAUCET = join(DATA_DIR, "faucet.json");
const RESOLUTIONS = join(DATA_DIR, "resolutions");

export interface TickOptions {
  dryRun: boolean;
  /** Also create markets whose window starts before this time (bootstrap), beyond the series lead. */
  until?: number;
  /** Only create markets whose spec id matches this regex. */
  only?: RegExp;
  /** Skip resolve/recycle/redeem (create-only run). */
  createOnly?: boolean;
}

interface Ctx {
  k: Keeper;
  now: number;
  opts: TickOptions;
  reg: Registry;
  views: Map<string, MarketView>;
  sol: number;
  usdc: number;
  history: Partial<Record<Asset, FundingSample[]>>;
  predicted: Partial<Record<Asset, FundingSample>>;
  errors: string[];
  actions: string[];
}

// ---------------------------------------------------------------------------------------------------------------

export async function tick(opts: TickOptions): Promise<number> {
  const release = opts.dryRun ? () => {} : acquireLock(join(LOG_DIR, "tick.lock"));
  if (!release) {
    log("another tick is running (logs/tick.lock); exiting");
    return 0;
  }
  try {
    return await runTick(opts);
  } finally {
    release();
  }
}

async function runTick(opts: TickOptions): Promise<number> {
  const startedAt = nowSec();
  const k = keeper();
  log(`${opts.dryRun ? "PLAN (dry run)" : "TICK"} keeper ${k.pubkey.toBase58()} rpc ${redactUrl(rpcUrl())}`);
  const ctx: Ctx = {
    k,
    now: startedAt,
    opts,
    reg: readJson<Registry>(REGISTRY, { version: 1, keeper: k.pubkey.toBase58(), markets: {} }),
    views: new Map(),
    sol: 0,
    usdc: 0,
    history: {},
    predicted: {},
    errors: [],
    actions: [],
  };

  // 1. read (first wait for the network: the laptop may just have woken up or lost wifi)
  if (!opts.dryRun) await waitForNetwork(k);
  const bal = await withRetry("balances", () => k.pm.balances(k.pubkey));
  ctx.sol = bal.sol;
  ctx.usdc = bal.usdc;
  ctx.views = await listKeeperMarkets(k);
  log(`balances: ${ctx.sol.toFixed(4)} SOL, ${ctx.usdc.toFixed(2)} mUSDC; ${ctx.views.size} keeper markets on chain`);
  await loadFunding(ctx);

  const candidates = candidateSpecs(ctx);

  // 2-4. resolve, recycle, redeem
  if (!opts.createOnly) {
    for (const spec of candidates) {
      const view = ctx.views.get(addressOf(ctx, spec));
      if (!view) continue;
      const rec = record(ctx, spec, view);
      await step(ctx, rec, "resolve", () => maybeResolve(ctx, spec, rec, view));
      await step(ctx, rec, "recycle", () => maybeRecycle(ctx, rec, view));
      await step(ctx, rec, "redeem", () => maybeRedeem(ctx, rec, view));
    }
  }

  // 5-6. faucet + create
  const due = candidates.filter((s) => isDue(ctx, s) && !ctx.views.has(addressOf(ctx, s)));
  await step(ctx, null, "faucet", () => maybeFaucet(ctx, due.length));
  let created = 0;
  for (const spec of due) {
    if (created >= CONFIG.maxCreatesPerTick) {
      log(`create: cap of ${CONFIG.maxCreatesPerTick} per tick reached, rest next tick`);
      break;
    }
    if (ctx.sol < CONFIG.minSolReserve + CONFIG.solPerCreate) {
      ctx.errors.push(`SOL LOW (${ctx.sol.toFixed(4)}): creation stopped`);
      log(`create: SOL LOW (${ctx.sol.toFixed(4)} SOL), not creating ${spec.id} - top up the keeper`);
      break;
    }
    if (ctx.usdc < CONFIG.seedUsdc) {
      log(`create: ${ctx.usdc.toFixed(2)} mUSDC < seed ${CONFIG.seedUsdc}; ${spec.id} waits for the next tick`);
      ctx.actions.push(`wait-funds ${spec.id}`);
      continue;
    }
    const ok = await step(ctx, null, `create ${spec.id}`, () => create(ctx, spec));
    if (ok) created++;
  }

  // 7. state
  if (!opts.dryRun) {
    writeJson(REGISTRY, ctx.reg);
    try {
      ctx.views = await listKeeperMarkets(k);
      const b = await withRetry("balances", () => k.pm.balances(k.pubkey));
      ctx.sol = b.sol;
      ctx.usdc = b.usdc;
    } catch (e) {
      ctx.errors.push(`final read: ${errMsg(e)}`);
    }
    writeJson(STATE, buildState(ctx, startedAt));
  }
  log(`${opts.dryRun ? "plan" : "tick"} done: ${ctx.actions.length} actions, ${ctx.errors.length} errors` + (ctx.errors.length ? `\n  - ${ctx.errors.join("\n  - ")}` : ""));
  return ctx.errors.length ? 1 : 0;
}

/**
 * Wait until the RPC answers (up to NETWORK_WAIT_SEC): after a wifi loss or a wake from sleep the first hourly
 * run would otherwise fail and the next attempt would be an hour later. Throws if the network stays down.
 */
const NETWORK_WAIT_SEC = 20 * 60;
async function waitForNetwork(k: Keeper): Promise<void> {
  const t0 = nowSec();
  for (let i = 0; ; i++) {
    try {
      await k.pm.connection.getSlot();
      if (i > 0) log(`network back after ${nowSec() - t0}s`);
      return;
    } catch (e) {
      if (nowSec() - t0 > NETWORK_WAIT_SEC) throw new Error(`network down for ${NETWORK_WAIT_SEC / 60} min: ${errMsg(e)}`);
      if (i === 0) log(`network unavailable (${errMsg(e).slice(0, 100)}); waiting up to ${NETWORK_WAIT_SEC / 60} min`);
      await new Promise((r) => setTimeout(r, Math.min(60_000, 5_000 * 2 ** i)));
    }
  }
}

/** Run one step; a failure is logged and recorded but never stops the tick. */
async function step(ctx: Ctx, rec: MarketRecord | null, name: string, fn: () => Promise<unknown>): Promise<boolean> {
  try {
    await fn();
    return true;
  } catch (e) {
    const msg = errMsg(e).slice(0, 400);
    ctx.errors.push(`${rec ? rec.id + " " : ""}${name}: ${msg}`);
    log(`ERROR ${rec ? rec.id + " " : ""}${name}: ${msg}`);
    if (rec) rec.lastError = { at: nowSec(), step: name, msg };
    if (!ctx.opts.dryRun) writeJson(REGISTRY, ctx.reg);
    return false;
  }
}

function addressOf(ctx: Ctx, spec: FundingMarketSpec): string {
  return ctx.k.pm.marketAddressFor(spec.id).toBase58();
}

function isDue(ctx: Ctx, s: PlannedSpec): boolean {
  if (ctx.opts.only && !ctx.opts.only.test(s.id)) return false;
  if (ctx.now > s.createUntil) return false;
  return ctx.now >= s.createFrom || (ctx.opts.until !== undefined && s.windowStart <= ctx.opts.until);
}

/** Lineup specs from rescanDays ago up to the creation horizon, plus every spec in the registry. */
function candidateSpecs(ctx: Ctx): PlannedSpec[] {
  const maxLead = Math.max(...CONFIG.series.map((s) => s.leadSec));
  const horizon = Math.max(ctx.now + maxLead, ctx.opts.until ?? 0);
  const byId = new Map(specsBetween(ctx.now - CONFIG.rescanDays * 86400, horizon).map((s) => [s.id, s] as const));
  for (const id of Object.keys(ctx.reg.markets)) {
    if (byId.has(id)) continue;
    const s = specFromId(id) ?? registrySpec(ctx.reg.markets[id]);
    if (s) byId.set(id, s);
  }
  return [...byId.values()].sort((a, b) => a.windowStart - b.windowStart || a.id.localeCompare(b.id));
}

/** A registry entry whose series was removed from config: rebuild a PlannedSpec from the stored spec. */
function registrySpec(r: MarketRecord): PlannedSpec {
  return {
    ...r.spec,
    series: r.series,
    endTs: r.endTs,
    createFrom: Infinity,
    createUntil: -Infinity,
    resolveFrom: r.spec.windowEnd + CONFIG.resolveDelaySec,
  };
}

function record(ctx: Ctx, spec: PlannedSpec, view?: MarketView): MarketRecord {
  let r = ctx.reg.markets[spec.id];
  if (!r) {
    const { series: _s, endTs: _e, createFrom: _f, createUntil: _u, resolveFrom: _r, ...core } = spec;
    r = {
      id: spec.id,
      series: spec.series,
      spec: core,
      endTs: spec.endTs,
      marketId: view?.marketId ?? 0,
      address: addressOf(ctx, spec),
      appUrl: view?.appUrl ?? "",
    };
    if (!ctx.opts.dryRun) ctx.reg.markets[spec.id] = r;
  }
  if (view) {
    r.marketId = view.marketId;
    r.appUrl = view.appUrl;
  }
  return r;
}

// ---------------------------------------------------------------------------------------------------------------
// Funding data: 30 days of settled Phoenix funding per asset (seed prices, live TWAP, archive), plus predicted.

async function loadFunding(ctx: Ctx): Promise<void> {
  const assets = [...new Set(CONFIG.series.flatMap((s) => s.assets))];
  const adapter = ADAPTERS[CONFIG.venue];
  for (const a of assets) {
    try {
      const h = await adapter.fetchSettled(a, ctx.now - (CONFIG.seedLookbackDays + 2) * 86400, ctx.now);
      ctx.history[a] = h;
      if (!ctx.opts.dryRun) appendSamples(CONFIG.venue, a, h, DATA_DIR); // own archive: data/samples/
    } catch (e) {
      log(`funding: ${CONFIG.venue} ${a} history unavailable (${errMsg(e).slice(0, 120)}); using archive`);
      ctx.history[a] = readSamples(CONFIG.venue, a, DATA_DIR);
    }
    try {
      ctx.predicted[a] = await adapter.fetchPredicted(a);
    } catch {
      /* display only */
    }
  }
}

// ---------------------------------------------------------------------------------------------------------------
// 2. Resolve

async function maybeResolve(ctx: Ctx, spec: PlannedSpec, rec: MarketRecord, view: MarketView): Promise<void> {
  if (view.resolved) {
    if (!rec.resolveTx && !ctx.opts.dryRun) await adoptExistingResolution(ctx, spec, rec, view);
    return;
  }
  if (ctx.now < spec.resolveFrom) return;
  const { k, now } = ctx;
  const deadline = spec.windowEnd + CONFIG.resolveRetrySec;

  let samples: FundingSample[];
  let source: ResolutionRecord["source"] = "api";
  try {
    samples = await ADAPTERS[spec.venue].fetchSettled(spec.asset, spec.windowStart, spec.windowEnd);
  } catch (e) {
    if (now < deadline) {
      log(`resolve ${spec.id}: venue API error (${errMsg(e).slice(0, 100)}); retry next tick (until ${iso(deadline)})`);
      return;
    }
    samples = readSamples(spec.venue, spec.asset, DATA_DIR);
    source = "archive";
  }
  const d = computeResolutionDetailed(samples, spec); // throws on conflicting duplicates -> manual check
  const r = d.resolution;
  if (r.outcome === "INVALID" && now < deadline) {
    log(`resolve ${spec.id}: coverage ${(d.coverage * 100).toFixed(0)} % < 80 %; retry next tick (until ${iso(deadline)})`);
    return;
  }
  const side: Side = r.outcome === "YES" ? "YES" : "NO"; // INVALID resolves NO (RESOLUTION.md §5)
  const memo = `solding:v1:${spec.id}:${side}:${r.twapApr.toFixed(6)}:${r.samplesSha256}`;
  const res: ResolutionRecord = {
    outcome: r.outcome,
    onchainOutcome: side,
    twapApr: r.twapApr,
    sampleCount: r.sampleCount,
    expectedSamples: d.expectedSamples,
    coverage: +d.coverage.toFixed(6),
    samplesSha256: r.samplesSha256,
    source,
    memo,
    computedAt: now,
  };
  ctx.actions.push(`resolve ${spec.id} -> ${side} (twap ${(r.twapApr * 100).toFixed(4)} % vs ${(spec.strikeApr * 100).toFixed(2)} %)`);
  log(`resolve ${spec.id}: TWAP ${(r.twapApr * 100).toFixed(4)} % APR, ${r.sampleCount}/${d.expectedSamples} samples -> ${r.outcome}${r.outcome === "INVALID" ? " (resolves NO)" : ""}`);
  if (ctx.opts.dryRun) return;

  // Artifacts first (exact hashed bytes), then the tx. A rerun recomputes the same files from the same data.
  writeFileAtomic(join(RESOLUTIONS, `${spec.id}.samples.json`), d.canonical);
  rec.resolution = res;
  writeArtifact(spec, rec, d.twapHourly);

  const market = new web3.PublicKey(view.address);
  const sig = await withRetry("resolve", async () => {
    const m = await k.pm.fetchRaw(market);
    if (m.resolved) return null; // a previous attempt landed
    return resolveWithMemo(k, market, side, memo);
  });
  rec.resolveTx = sig ?? (await findMemoTx(ctx, market, spec.id)) ?? undefined;
  rec.resolvedAt = nowSec();
  view.resolved = true;
  view.winner = side;
  writeArtifact(spec, rec, d.twapHourly);
  writeJson(REGISTRY, ctx.reg);
  log(`resolve ${spec.id}: resolved ${side}, tx ${rec.resolveTx}`);
}

/** Market resolved on chain but the registry lost the tx: recover the memo tx and rebuild the artifacts. */
async function adoptExistingResolution(ctx: Ctx, spec: PlannedSpec, rec: MarketRecord, view: MarketView): Promise<void> {
  const market = new web3.PublicKey(view.address);
  rec.resolveTx = (await findMemoTx(ctx, market, spec.id)) ?? undefined;
  rec.resolvedAt ??= ctx.now;
  if (!rec.resolution && rec.resolveTx) {
    const memo = (await ctx.k.pm.connection.getSignaturesForAddress(market, { limit: 50 })).find((s) => s.signature === rec.resolveTx)?.memo;
    log(`resolve ${spec.id}: already resolved on chain (${view.winner}); memo ${memo ?? "?"}`);
  }
}

async function findMemoTx(ctx: Ctx, market: InstanceType<typeof web3.PublicKey>, id: string): Promise<string | null> {
  const sigs = await withRetry("signatures", () => ctx.k.pm.connection.getSignaturesForAddress(market, { limit: 50 }));
  return sigs.find((s) => s.memo?.includes(`solding:v1:${id}:`))?.signature ?? null;
}

function writeArtifact(spec: PlannedSpec, rec: MarketRecord, twapHourly: number): void {
  const r = rec.resolution!;
  writeJson(join(RESOLUTIONS, `${spec.id}.json`), {
    rule: "docs/RESOLUTION.md (v1)",
    spec: rec.spec,
    market: { address: rec.address, marketId: rec.marketId, endTs: rec.endTs, appUrl: rec.appUrl, program: DEVNET.programId.toBase58(), cluster: "devnet" },
    resolution: {
      marketId: spec.id,
      twapApr: r.twapApr,
      sampleCount: r.sampleCount,
      outcome: r.outcome,
      samplesSha256: r.samplesSha256,
    },
    onchainOutcome: r.onchainOutcome,
    coverage: r.coverage,
    expectedSamples: r.expectedSamples,
    twapHourly,
    source: r.source,
    samplesFile: `${spec.id}.samples.json`,
    memo: r.memo,
    resolveTx: rec.resolveTx ?? null,
    resolvedAt: rec.resolvedAt ? iso(rec.resolvedAt) : null,
    computedAt: iso(r.computedAt),
  });
}

// ---------------------------------------------------------------------------------------------------------------
// 3-4. Recover the seed liquidity

/** After endTs (trading closed), before resolution: claim LP residuals and burn YES+NO pairs for mUSDC. */
async function maybeRecycle(ctx: Ctx, rec: MarketRecord, view: MarketView): Promise<void> {
  if (view.resolved || rec.recycledAt || ctx.now < view.endTs) return;
  ctx.actions.push(`recycle ${rec.id}`);
  if (ctx.opts.dryRun) return;
  const market = new web3.PublicKey(view.address);
  const claim = await withRetry("claimLpResiduals", () => claimResiduals(ctx.k, market));
  if (claim) addTx(rec, "claim_lp_residuals", claim);
  const pairs = await withRetry("redeemPair", () => redeemPairs(ctx.k, market));
  if (pairs) {
    addTx(rec, "redeem_pair", pairs.sig, pairs.amount);
    ctx.usdc += pairs.amount;
  }
  rec.recycledAt = nowSec();
  log(`recycle ${rec.id}: residuals ${claim ? "claimed" : "none"}, ${pairs ? pairs.amount.toFixed(2) : 0} mUSDC of pairs redeemed`);
}

/** After resolution: claim residuals (if any are left) and winning tokens. */
async function maybeRedeem(ctx: Ctx, rec: MarketRecord, view: MarketView): Promise<void> {
  if (!view.resolved || rec.redeemedAt) return;
  ctx.actions.push(`redeem ${rec.id}`);
  if (ctx.opts.dryRun) return;
  const market = new web3.PublicKey(view.address);
  const before = ctx.usdc;
  const claim = await withRetry("claimLpResiduals", () => claimResiduals(ctx.k, market));
  if (claim) addTx(rec, "claim_lp_residuals", claim);
  const win = await withRetry("claimWinnings", () => claimWinnings(ctx.k, market));
  if (win) addTx(rec, "claim_winnings", win);
  const left = await ctx.k.pm.positions(market, ctx.k.pubkey);
  if (left.yes === 0 && left.no === 0) rec.redeemedAt = nowSec();
  ctx.usdc = (await ctx.k.pm.balances(ctx.k.pubkey)).usdc;
  log(`redeem ${rec.id}: +${(ctx.usdc - before).toFixed(2)} mUSDC${rec.redeemedAt ? "" : " (positions left, retry next tick)"}`);
}

function addTx(rec: MarketRecord, step: string, sig: string, amount?: number): void {
  (rec.txs ??= []).push({ step, sig, at: nowSec(), ...(amount !== undefined ? { amount } : {}) });
}

// ---------------------------------------------------------------------------------------------------------------
// 5. Faucet

async function maybeFaucet(ctx: Ctx, dueCount: number): Promise<void> {
  const need = Math.min(dueCount, CONFIG.maxCreatesPerTick) * CONFIG.seedUsdc;
  if (ctx.usdc >= need && ctx.usdc >= CONFIG.faucet.floorUsdc) return;
  const fl = readJson<FaucetLog>(FAUCET, { note: "", claims: [] });
  const recent = fl.claims.filter((c) => c.ok && ctx.now - c.at < 86400);
  const lastMine = Math.max(0, ...fl.claims.filter((c) => c.ok && c.wallet === ctx.k.pubkey.toBase58()).map((c) => c.at));
  if (recent.length >= CONFIG.faucet.maxClaimsPer24h) {
    log(`faucet: ${recent.length} claims from this machine in 24 h (limit ${CONFIG.faucet.maxClaimsPer24h}); not claiming`);
    return;
  }
  const blockedUntil = Math.max(0, ...fl.claims.map((c) => c.retryAfterAt ?? 0));
  if (ctx.now < blockedUntil) {
    log(`faucet: refused earlier with retry-after; next try after ${iso(blockedUntil)}`);
    return;
  }
  if (ctx.now - lastMine < CONFIG.faucet.minIntervalSec) {
    log(`faucet: keeper claimed ${Math.round((ctx.now - lastMine) / 60)} min ago; next claim after ${iso(lastMine + CONFIG.faucet.minIntervalSec)}`);
    return;
  }
  ctx.actions.push(`faucet claim (have ${ctx.usdc.toFixed(0)}, need ${need})`);
  if (ctx.opts.dryRun) return;
  const r = await claimFaucet(ctx.k.pubkey);
  fl.note ||= "pm-AMM devnet faucet claims made from this machine (limits: 1 / wallet / hour, 5 / IP / day).";
  if (r.ok) {
    await withRetry("confirm faucet", () => ctx.k.pm.connection.confirmTransaction(r.signature, "confirmed"));
    fl.claims.push({ at: nowSec(), wallet: ctx.k.pubkey.toBase58(), by: "keeper", ok: true, signature: r.signature, amount: r.amount });
    ctx.usdc = (await withRetry("balances", () => ctx.k.pm.balances(ctx.k.pubkey))).usdc;
    log(`faucet: +${r.amount} mUSDC (tx ${r.signature}); now ${ctx.usdc.toFixed(2)}`);
  } else {
    fl.claims.push({ at: nowSec(), wallet: ctx.k.pubkey.toBase58(), by: "keeper", ok: false, error: `${r.status} ${r.error}`,
      ...(r.retryAfterSecs ? { retryAfterAt: nowSec() + r.retryAfterSecs } : {}) });
    log(`faucet: refused ${r.status} ${r.error}${r.retryAfterSecs ? ` (retry after ${r.retryAfterSecs}s)` : ""}`);
  }
  writeJson(FAUCET, fl);
}

// ---------------------------------------------------------------------------------------------------------------
// 6. Create

async function create(ctx: Ctx, spec: PlannedSpec): Promise<void> {
  const seed: SeedPrice = seedPriceFor(spec, ctx.history[spec.asset], ctx.now);
  ctx.actions.push(`create ${spec.id} seed ${CONFIG.seedUsdc} @ ${seed.bps / 100} %`);
  log(`create ${spec.id}: "${spec.question}" endTs ${isoMin(spec.endTs)}, seed ${CONFIG.seedUsdc} mUSDC @ YES ${seed.bps / 100} % (${seed.basis})`);
  if (ctx.opts.dryRun) return;
  // The wrapper sets endTs = spec.windowEnd; our rule is endTs = windowStart, so pass a copy with windowEnd = endTs.
  // The market id only depends on spec.id, and the on-chain name is spec.question (<= 64 bytes).
  const res = await withRetry("createMarket", () =>
    ctx.k.pm.createMarket({ ...spec, windowEnd: spec.endTs }, CONFIG.seedUsdc, { initialPriceBps: seed.bps }),
  );
  const rec = record(ctx, spec);
  rec.marketId = res.marketId;
  rec.appUrl = `${DEVNET.appUrl}/market/${res.marketId}`;
  rec.seed = { usdc: CONFIG.seedUsdc, priceBps: seed.bps, pEmp: seed.pEmp, basis: seed.basis };
  rec.createdAt ??= nowSec();
  if (res.signature) rec.createTx = res.signature;
  delete rec.lastError;
  if (res.created) {
    ctx.usdc -= CONFIG.seedUsdc;
    ctx.sol -= 0.028;
  }
  writeJson(REGISTRY, ctx.reg);
  log(`create ${spec.id}: ${res.created ? `created ${res.market.toBase58()} tx ${res.signature}` : "already existed"} -> ${rec.appUrl}`);
}

// ---------------------------------------------------------------------------------------------------------------
// 7. state.json (read by apps/web)

type Status = "open" | "averaging" | "awaiting_resolution" | "resolved";

function statusOf(now: number, spec: FundingMarketSpec, view: MarketView): Status {
  if (view.resolved) return "resolved";
  if (now < view.endTs) return "open";
  if (now < spec.windowEnd) return "averaging";
  return "awaiting_resolution";
}

function liveTwap(ctx: Ctx, spec: FundingMarketSpec) {
  const h = ctx.history[spec.asset];
  if (!h || ctx.now < spec.windowStart) return null;
  const until = Math.min(spec.windowEnd, Math.floor(ctx.now / 3600) * 3600 + 3600);
  const xs = h.filter((s) => s.ts >= spec.windowStart && s.ts < until);
  if (!xs.length) return { apr: null, samples: 0, expected: (spec.windowEnd - spec.windowStart) / 3600 };
  const apr = +((xs.reduce((a, s) => a + s.rateHourly, 0) / xs.length) * 8760).toFixed(6);
  return { apr, samples: xs.length, expected: (spec.windowEnd - spec.windowStart) / 3600 };
}

function buildState(ctx: Ctx, startedAt: number) {
  const markets = Object.values(ctx.reg.markets)
    .map((r) => {
      const v = ctx.views.get(r.address);
      if (!v) return null;
      const status = statusOf(ctx.now, r.spec, v);
      return {
        id: r.id,
        series: r.series,
        venue: r.spec.venue,
        asset: r.spec.asset,
        strikeApr: r.spec.strikeApr,
        question: r.spec.question,
        name: v.name,
        windowStart: r.spec.windowStart,
        windowEnd: r.spec.windowEnd,
        endTs: v.endTs,
        resolveAfter: r.spec.windowEnd + CONFIG.resolveDelaySec,
        status,
        address: r.address,
        marketId: r.marketId,
        appUrl: r.appUrl,
        yesPrice: +v.yesPrice.toFixed(6),
        noPrice: +v.noPrice.toFixed(6),
        totalLpShares: v.totalLpShares,
        seed: r.seed ?? null,
        createTx: r.createTx ?? null,
        createdAt: r.createdAt ?? null,
        liveTwap: status === "averaging" || status === "awaiting_resolution" ? liveTwap(ctx, r.spec) : null,
        resolution: r.resolution
          ? {
              ...r.resolution,
              winner: v.winner,
              resolveTx: r.resolveTx ?? null,
              resolvedAt: r.resolvedAt ?? null,
              artifact: `resolutions/${r.id}.json`,
              samplesFile: `resolutions/${r.id}.samples.json`,
            }
          : v.resolved
            ? { winner: v.winner, resolveTx: r.resolveTx ?? null }
            : null,
      };
    })
    .filter((m) => m !== null)
    .sort((a, b) => b.windowStart - a.windowStart || a.id.localeCompare(b.id));

  const maxLead = Math.max(...CONFIG.series.map((s) => s.leadSec));
  const upcoming = specsBetween(ctx.now, ctx.now + maxLead + 6 * 3600)
    .filter((s) => !ctx.views.has(addressOf(ctx, s)) && ctx.now <= s.createUntil)
    .map((s) => ({ id: s.id, question: s.question, windowStart: s.windowStart, windowEnd: s.windowEnd, createFrom: s.createFrom }));

  const funding = Object.fromEntries(
    Object.entries(ctx.history).map(([a, h]) => {
      const last = h?.length ? h.reduce((x, y) => (y.ts > x.ts ? y : x)) : null;
      const p = ctx.predicted[a as Asset];
      return [
        a,
        {
          venue: CONFIG.venue,
          lastSettled: last ? { ts: last.ts, rateHourly: last.rateHourly, apr: last.apr } : null,
          predicted: p ? { ts: p.ts, rateHourly: p.rateHourly, apr: p.apr } : null,
          last24h: (h ?? []).filter((s) => s.ts > ctx.now - 86400).sort((x, y) => x.ts - y.ts).map((s) => ({ ts: s.ts, apr: s.apr })),
        },
      ];
    }),
  );

  return {
    generatedAt: nowSec(),
    generatedAtIso: iso(nowSec()),
    tickStartedAt: startedAt,
    cluster: "devnet",
    programId: DEVNET.programId.toBase58(),
    usdcMint: DEVNET.usdcMint.toBase58(),
    keeper: { address: ctx.k.pubkey.toBase58(), sol: +ctx.sol.toFixed(6), usdc: +ctx.usdc.toFixed(6) },
    rules: {
      doc: "docs/RESOLUTION.md",
      venue: CONFIG.venue,
      tradingCloses: "windowStart (pm-AMM endTs)",
      resolveAfterSec: CONFIG.resolveDelaySec,
      minCoverage: 0.8,
      belowCoverage: "NO",
      memo: "solding:v1:<specId>:<YES|NO>:<twapApr 6dp>:<samplesSha256>",
    },
    lineup: CONFIG.series.map((s) => ({ name: s.name, assets: s.assets, strikes: s.strikes, hours: s.hours, startHoursUtc: s.startHoursUtc, leadSec: s.leadSec })),
    funding,
    markets,
    upcoming,
    lastTick: { actions: ctx.actions, errors: ctx.errors },
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Self-test: a small 1 h market (series "test", id prefixed TEST-) that goes through the same tick path
// (recycle at windowStart, resolve + memo at windowEnd + 5 min, redeem). Used before the first real resolution.

export async function createTestMarket(windowStart: number, hours: number, seedUsdc: number, strike = 0.1095): Promise<number> {
  const k = keeper();
  const reg = readJson<Registry>(REGISTRY, { version: 1, keeper: k.pubkey.toBase58(), markets: {} });
  const d = new Date(windowStart * 1000);
  const spec: PlannedSpec = {
    id: `TEST-SOL-${CONFIG.venue}-gt${+(strike * 100).toFixed(4)}-${isoMin(windowStart).replace(/[-:]/g, "")}-${hours}h`,
    venue: CONFIG.venue,
    asset: "SOL",
    strikeApr: strike,
    windowStart,
    windowEnd: windowStart + hours * 3600,
    question: `TEST SOL Phoenix funding >${+(strike * 100).toFixed(4)}% APR? ${hours}h TWAP ${d.getUTCDate()}/${d.getUTCMonth() + 1} ${String(d.getUTCHours()).padStart(2, "0")}:00Z`,
    series: "test",
    endTs: windowStart,
    createFrom: 0,
    createUntil: windowStart - 305,
    resolveFrom: windowStart + hours * 3600 + CONFIG.resolveDelaySec,
  };
  if (Buffer.byteLength(spec.question) > 64) throw new Error(`name too long: ${spec.question}`);
  const res = await withRetry("createMarket", () => k.pm.createMarket({ ...spec, windowEnd: spec.endTs }, seedUsdc, { initialPriceBps: 5000 }));
  const { series: _s, endTs: _e, createFrom: _f, createUntil: _u, resolveFrom: _r, ...core } = spec;
  reg.markets[spec.id] ??= {
    id: spec.id,
    series: "test",
    spec: core,
    endTs: spec.endTs,
    marketId: res.marketId,
    address: res.market.toBase58(),
    appUrl: `${DEVNET.appUrl}/market/${res.marketId}`,
    seed: { usdc: seedUsdc, priceBps: 5000, pEmp: null, basis: "test market, 50 %" },
    createdAt: nowSec(),
    createTx: res.signature,
  };
  writeJson(REGISTRY, reg);
  log(`test market ${spec.id}: ${res.created ? "created" : "exists"} ${res.market.toBase58()} tx ${res.signature ?? "-"} ${DEVNET.appUrl}/market/${res.marketId}`);
  return 0;
}

// ---------------------------------------------------------------------------------------------------------------
// status

/** Markdown table of the registry (for docs/KEEPER.md). Reads data/markets.json only, no RPC. */
export function marketsMarkdown(): string {
  const reg = readJson<Registry>(REGISTRY, { version: 1, keeper: "", markets: {} });
  const rows = Object.values(reg.markets).sort((a, b) => a.spec.windowStart - b.spec.windowStart || a.id.localeCompare(b.id));
  const sx = (s?: string) => (s ? `[\`${s.slice(0, 8)}…\`](https://solscan.io/tx/${s}?cluster=devnet)` : "-");
  const lines = [
    "| spec id | window (UTC) | seed YES | market address | app id | create tx | resolution |",
    "|---|---|---|---|---|---|---|",
    ...rows.map((r) => {
      const res = r.resolution ? `${r.resolution.onchainOutcome} (TWAP ${(r.resolution.twapApr * 100).toFixed(4)} %) ${sx(r.resolveTx)}` : "pending";
      return `| \`${r.id}\` | ${isoMin(r.spec.windowStart)} → ${isoMin(r.spec.windowEnd).slice(11)}${r.spec.windowEnd - r.spec.windowStart >= 86400 ? " +1d" : ""} | ${r.seed ? r.seed.priceBps / 100 + " %" : "-"} | \`${r.address}\` | [${r.marketId}](${r.appUrl}) | ${sx(r.createTx)} | ${res} |`;
    }),
  ];
  return lines.join("\n");
}

export async function status(): Promise<number> {
  const k = keeper();
  const reg = readJson<Registry>(REGISTRY, { version: 1, keeper: k.pubkey.toBase58(), markets: {} });
  const [bal, views] = await Promise.all([withRetry("balances", () => k.pm.balances(k.pubkey)), listKeeperMarkets(k)]);
  const now = nowSec();
  console.log(`keeper ${k.pubkey.toBase58()}  ${bal.sol.toFixed(4)} SOL  ${bal.usdc.toFixed(2)} mUSDC  (${views.size} markets on chain)`);
  const rows = Object.values(reg.markets)
    .sort((a, b) => a.spec.windowStart - b.spec.windowStart || a.id.localeCompare(b.id))
    .map((r) => {
      const v = views.get(r.address);
      return {
        id: r.id,
        status: v ? statusOf(now, r.spec, v) : "not on chain",
        yes: v ? `${(v.yesPrice * 100).toFixed(1)}%` : "-",
        closes: isoMin(r.endTs),
        resolves: isoMin(r.spec.windowEnd + CONFIG.resolveDelaySec),
        outcome: r.resolution ? `${r.resolution.onchainOutcome} (${(r.resolution.twapApr * 100).toFixed(3)}%)` : "-",
        marketId: r.marketId,
        error: r.lastError ? `${r.lastError.step}: ${r.lastError.msg.slice(0, 40)}` : "",
      };
    });
  console.table(rows);
  return 0;
}

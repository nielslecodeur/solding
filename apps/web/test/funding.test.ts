// Practice-money funding: Spark faucet error parsing, Solding fallback verdicts, trade pre-flight order.
import assert from "node:assert/strict";
import { test } from "node:test";
import { faucetScope, parseRetryText, retryAfter, type FundResult, type SponsorResult } from "../lib/burner";
import { faucetFailure, fundingVerdict, sponsorFailure, waitText } from "../lib/onboarding";
import { NO_MONEY_MESSAGE, friendlyTradeError, tradeBlocker } from "../lib/trade";

// Spark's faucet texts (pm-amm app/src/app/api/faucet/route.ts, tooMany()).
const GLOBAL = "The faucet hit its daily cap — try again in 6 h";
const IP = "Too many faucet requests from your network — try again in 14 h";
const WALLET = "This wallet already used the faucet — try again in 37 min";
const headers = (h: Record<string, string> = {}) => ({ get: (k: string) => h[k.toLowerCase()] ?? null });
const sparkFail = (error: string, extra: Partial<Extract<FundResult, { ok: false }>> = {}): Extract<FundResult, { ok: false }> => ({
  ok: false,
  error: `mUSDC faucet: ${error}`,
  status: 429,
  retryAfterSec: parseRetryText(error),
  ...extra,
});

test("parseRetryText reads Spark's wait", () => {
  assert.equal(parseRetryText(GLOBAL), 6 * 3600);
  assert.equal(parseRetryText(IP), 14 * 3600);
  assert.equal(parseRetryText(WALLET), 37 * 60);
  assert.equal(parseRetryText("try again in 30 s"), 30);
  assert.equal(parseRetryText("try again in 2 hours"), 7200);
  assert.equal(parseRetryText("Faucet not configured"), undefined);
  assert.equal(parseRetryText(""), undefined);
});

test("retryAfter: header, then JSON field, then the error text", () => {
  assert.equal(retryAfter(headers({ "retry-after": "120" }), { error: GLOBAL }), 120);
  assert.equal(retryAfter(headers(), { retryAfter: 90, error: GLOBAL }), 90);
  assert.equal(retryAfter(headers(), { error: GLOBAL }), 21600);
  assert.equal(retryAfter(headers({ "retry-after": "nope" }), {}), undefined);
});

test("faucetScope tells the three limits apart", () => {
  assert.equal(faucetScope(GLOBAL), "global");
  assert.equal(faucetScope(IP), "ip");
  assert.equal(faucetScope(WALLET), "wallet");
  assert.equal(faucetScope("boom"), null);
});

test("waitText", () => {
  assert.equal(waitText(6 * 3600), "about 6 h");
  assert.equal(waitText(37 * 60), "about 37 min");
  assert.equal(waitText(20), "about 1 min");
  assert.equal(waitText(undefined), null);
});

test("faucetFailure: real wait, no 'Try again' for a long wait, offers own wallet", () => {
  const e = faucetFailure(sparkFail(GLOBAL));
  assert.match(e.message, /about 6 h/);
  assert.doesNotMatch(e.message, /an hour or so/);
  assert.match(e.message, /own Solana wallet/);
  assert.equal(e.retryable, false);
  assert.equal(e.retryAfterSec, 21600);
  // A short wait keeps the button.
  assert.equal(faucetFailure(sparkFail("This wallet already used the faucet — try again in 4 min")).retryable, true);
  // Unknown wait: "come back later", no button.
  const u = faucetFailure(sparkFail("Too many requests", { retryAfterSec: undefined }));
  assert.match(u.message, /come back later/);
  assert.equal(u.retryable, false);
  // Fallback empty too: says so.
  const fb: SponsorResult = { ok: false, status: 503, error: "Solding sponsor: sponsor is out of mUSDC (0 left)", code: "musdc_empty", musdcSkip: { code: "musdc_empty", error: "sponsor is out of mUSDC (0 left)" } };
  assert.match(faucetFailure(sparkFail(GLOBAL), fb).message, /backup supply is empty/);
  // Network error stays retryable.
  assert.equal(faucetFailure({ ok: false, error: "x", status: 0 }).retryable, true);
});

test("fundingVerdict: fallback paid → notice, no error", () => {
  const v = fundingVerdict({
    needUsdc: true,
    needSol: true,
    spark: sparkFail(GLOBAL),
    sponsor: { ok: true, signature: "sig", sol: 0.01, musdc: 100 },
  });
  assert.equal(v.error, null);
  assert.equal(v.usdcSource, "solding");
  assert.equal(v.usdcAdded, 100);
  assert.equal(v.solAdded, 0.01);
  assert.equal(v.notice, "Spark's faucet is busy today, so we gave you $100 of play money to start.");
});

test("fundingVerdict: everything refused → money error with the wait (step 2), even if SOL came", () => {
  const v = fundingVerdict({
    needUsdc: true,
    needSol: true,
    spark: sparkFail(GLOBAL),
    sponsor: { ok: true, signature: "sig", sol: 0.01, musdc: 0, musdcSkip: { code: "musdc_empty", error: "sponsor is out of mUSDC" } },
  });
  assert.equal(v.errorStep, 2);
  assert.ok(v.error);
  assert.match(v.error.message, /about 6 h/);
  assert.equal(v.error.retryable, false);
  assert.equal(v.solAdded, 0.01);
});

test("fundingVerdict: Spark ok, SOL already there → fine; SOL sponsor out → step 3 error", () => {
  const ok: FundResult = { ok: true, signature: "s", amount: 1000 };
  assert.equal(
    fundingVerdict({ needUsdc: true, needSol: true, spark: ok, sponsor: { ok: false, status: 409, error: "already", solSkip: { code: "sol_done", error: "already" } } }).error,
    null,
  );
  const v = fundingVerdict({ needUsdc: true, needSol: true, spark: ok, sponsor: { ok: false, status: 503, error: "sponsor is out of devnet SOL", code: "sol_empty" } });
  assert.equal(v.errorStep, 3);
  assert.equal(v.usdcSource, "spark");
  // Wallet already holds the fallback amount: not an error.
  assert.equal(
    fundingVerdict({ needUsdc: true, needSol: false, spark: sparkFail(GLOBAL), sponsor: { ok: false, status: 409, error: "held", musdcSkip: { code: "musdc_held", error: "held" } } }).error,
    null,
  );
});

test("sponsorFailure: 409 means fine", () => {
  assert.equal(sponsorFailure({ status: 409, error: "already sponsored" }), null);
  assert.equal(sponsorFailure({ status: 429, error: "limit reached for this IP" })?.retryable, false);
});

test("trade: no money wins over no fee credit", () => {
  assert.deepEqual(tradeBlocker({ sol: 0, usdc: 0 }, "buy", 10), { message: NO_MONEY_MESSAGE, fix: "money" });
  assert.equal(tradeBlocker({ sol: 0, usdc: 50 }, "buy", 10)?.fix, "fees");
  assert.equal(tradeBlocker({ sol: 0, usdc: 0 }, "sell", 10)?.fix, "fees");
  assert.match(tradeBlocker({ sol: 1, usdc: 5 }, "buy", 10)?.message ?? "", /\$5\.00 left/);
  assert.equal(tradeBlocker({ sol: 1, usdc: 50 }, "buy", 10), null);
  const noCredit = new Error("Simulation failed: Attempt to debit an account but found no record of a prior credit.");
  assert.equal(friendlyTradeError(noCredit).fix, "fees");
  assert.equal(friendlyTradeError(noCredit, { usdc: 0 }).fix, "money");
  assert.equal(friendlyTradeError(new Error("insufficient funds for rent")).fix, "fees");
  assert.equal(friendlyTradeError(new Error("custom program error: insufficient funds")).fix, "money");
});

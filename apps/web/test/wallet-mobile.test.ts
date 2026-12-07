// Mobile wallet helpers: universal-link formats and platform detection (lib/wallet/mobile.ts).
import assert from "node:assert/strict";
import { test } from "node:test";
import { DEVNET_HOWTO, WALLET_APPS, browseLink, canUseMobileWalletAdapter, isMobile, walletAppFromName } from "../lib/wallet/mobile";

const PAGE = "https://solding.vercel.app/market/sol-24h?x=1&connect=wallet";
const REF = "https://solding.vercel.app";
const ENC_PAGE = "https%3A%2F%2Fsolding.vercel.app%2Fmarket%2Fsol-24h%3Fx%3D1%26connect%3Dwallet";
const ENC_REF = "https%3A%2F%2Fsolding.vercel.app";

test("browse universal links follow each wallet's documented format", () => {
  assert.equal(browseLink("phantom", PAGE, REF), `https://phantom.com/ul/browse/${ENC_PAGE}?ref=${ENC_REF}`);
  assert.equal(browseLink("solflare", PAGE, REF), `https://solflare.com/ul/v1/browse/${ENC_PAGE}?ref=${ENC_REF}`);
  assert.equal(browseLink("backpack", PAGE, REF), `https://backpack.app/ul/v1/browse/${ENC_PAGE}?ref=${ENC_REF}`);
});

test("every wallet app has a devnet how-to", () => {
  for (const w of WALLET_APPS) assert.ok(DEVNET_HOWTO[w.id].includes("Devnet"));
  assert.equal(walletAppFromName("Phantom"), "phantom");
  assert.equal(walletAppFromName("Mobile Wallet Adapter"), null);
});

const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1";
const ANDROID_CHROME = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";
const ANDROID_WEBVIEW = "Mozilla/5.0 (Linux; Android 14; Pixel 8; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.6778.39 Mobile Safari/537.36";
const DESKTOP = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0";
const IPAD_DESKTOP_UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Safari/605.1.15";

test("platform detection", () => {
  assert.ok(isMobile(IPHONE));
  assert.ok(isMobile(ANDROID_CHROME));
  assert.ok(!isMobile(DESKTOP));
  assert.ok(!isMobile(IPAD_DESKTOP_UA, 0));
  assert.ok(isMobile(IPAD_DESKTOP_UA, 5));
  assert.ok(canUseMobileWalletAdapter(ANDROID_CHROME));
  assert.ok(!canUseMobileWalletAdapter(ANDROID_WEBVIEW)); // wallet in-app browser: the wallet is injected instead
  assert.ok(!canUseMobileWalletAdapter(IPHONE));
});

// Mobile wallet helpers (pure, no React): platform detection, "open this page in the wallet app" links,
// and the plain-English "switch to Devnet" how-to. Solding is DEVNET ONLY.
//
// Browse universal links (open a URL inside the wallet's in-app browser, no session needed), checked 2026-12-07:
//   Phantom : https://phantom.com/ul/browse/<url>?ref=<ref>
//             https://docs.phantom.com/phantom-deeplinks/other-methods/browse
//             (phantom.com/.well-known/apple-app-site-association claims /ul/*; phantom.app was returning 522)
//   Solflare: https://solflare.com/ul/v1/browse/<url>?ref=<ref>
//             https://docs.solflare.com/solflare/technical/deeplinks/other-methods/browse
//             https://github.com/solflare-wallet/deep-link-sample-app/blob/master/App.tsx (browseDapp)
//   Backpack: https://backpack.app/ul/v1/browse/<url>?ref=<ref>
//             https://docs.backpack.app/deeplinks/other-methods/browse
//             (backpack.app/.well-known/apple-app-site-association claims /ul/v1/*)
// `url` and `ref` are both required and URL-encoded (encodeURIComponent); `ref` is the requesting app's origin.

export type WalletApp = "phantom" | "solflare" | "backpack";

export const WALLET_APPS: { id: WalletApp; name: string }[] = [
  { id: "phantom", name: "Phantom" },
  { id: "solflare", name: "Solflare" },
  { id: "backpack", name: "Backpack" },
];

const BROWSE_BASE: Record<WalletApp, string> = {
  phantom: "https://phantom.com/ul/browse/",
  solflare: "https://solflare.com/ul/v1/browse/",
  backpack: "https://backpack.app/ul/v1/browse/",
};

/** Universal link that opens `pageUrl` inside the wallet app's browser. */
export function browseLink(app: WalletApp, pageUrl: string, origin: string): string {
  return `${BROWSE_BASE[app]}${encodeURIComponent(pageUrl)}?ref=${encodeURIComponent(origin)}`;
}

/** Where to find the Devnet switch in each wallet (mobile app menus). */
export const DEVNET_HOWTO: Record<WalletApp, string> = {
  phantom: "Settings → Developer settings → turn on Testnet mode → pick Solana Devnet",
  solflare: "Settings (gear) → Network → Devnet",
  backpack: "Settings → Preferences → Solana → RPC connection → Devnet",
};

/** Wallet-adapter wallet name ("Phantom", "Solflare", "Backpack"…) → our id, if we have a how-to for it. */
export function walletAppFromName(name: string | null | undefined): WalletApp | null {
  const n = (name ?? "").toLowerCase();
  return WALLET_APPS.find((w) => n.includes(w.id))?.id ?? null;
}

export function isIos(ua: string, maxTouchPoints = 0): boolean {
  // iPadOS Safari reports a Mac user agent: tell it apart by touch support.
  return /iphone|ipad|ipod/i.test(ua) || (/macintosh/i.test(ua) && maxTouchPoints > 1);
}

export function isAndroid(ua: string): boolean {
  return /android/i.test(ua);
}

export function isMobile(ua: string, maxTouchPoints = 0): boolean {
  return isIos(ua, maxTouchPoints) || isAndroid(ua) || /mobi/i.test(ua);
}

/** Same WebView test as @solana/wallet-adapter-react's getEnvironment (wallet in-app browsers are WebViews). */
export function isWebView(ua: string): boolean {
  return /(WebView|Version\/.+(Chrome)\/(\d+)\.(\d+)\.(\d+)\.(\d+)|; wv\).+(Chrome)\/(\d+)\.(\d+)\.(\d+)\.(\d+))/i.test(ua);
}

/** Android browser where Solana Mobile Wallet Adapter can reach an installed wallet app (Chrome etc., not a WebView). */
export function canUseMobileWalletAdapter(ua: string): boolean {
  return isAndroid(ua) && !isWebView(ua);
}

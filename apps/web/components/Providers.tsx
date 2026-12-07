"use client";

import { ConnectionProvider, WalletProvider, useWallet } from "@solana/wallet-adapter-react";
import { WalletModalProvider } from "@solana/wallet-adapter-react-ui";
import { SolflareWalletAdapter } from "@solana/wallet-adapter-solflare";
import type { Adapter } from "@solana/wallet-adapter-base";
import {
  SolanaMobileWalletAdapter,
  createDefaultAddressSelector,
  createDefaultAuthorizationResultCache,
  createDefaultWalletNotFoundHandler,
} from "@solana-mobile/wallet-adapter-mobile";
import { PublicKey, type Connection, type Transaction } from "@solana/web3.js";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { burnerKeypair, fundAccount, loadBurner, newBurner, saveBurner, type Burner } from "@/lib/burner";
import { browserRpcUrl, makeConnection } from "@/lib/rpc";
import { fetchPortfolio, keypairSigner, type Portfolio, type TxSigner } from "@/lib/trade";
import {
  MIN_SOL,
  MIN_USDC,
  ONBOARDING_IDLE,
  fundingVerdict,
  type FriendlyError,
  type FundingVerdict,
  type OnboardingState,
} from "@/lib/onboarding";
import { canUseMobileWalletAdapter } from "@/lib/wallet/mobile";
import { ConnectProvider } from "./wallet/ConnectSheet";
import "@solana/wallet-adapter-react-ui/styles.css";

export function Providers({ children }: { children: ReactNode }) {
  // Solflare explicitly; every Wallet Standard wallet (Phantom, Backpack, Solflare extension…) is auto-detected.
  // Android Chrome: Solana Mobile Wallet Adapter (reaches Phantom/Solflare/… apps on the phone). wallet-adapter-react
  // would add it by itself, but with a cluster guessed from the RPC URL: our /api/rpc proxy has no "devnet" in it, so
  // it would ask the wallet for mainnet. Registering it here pins devnet.
  const wallets = useMemo(() => {
    const list: Adapter[] = [new SolflareWalletAdapter()];
    if (typeof window !== "undefined" && canUseMobileWalletAdapter(navigator.userAgent))
      list.unshift(
        new SolanaMobileWalletAdapter({
          addressSelector: createDefaultAddressSelector(),
          appIdentity: { name: "Solding", uri: window.location.origin, icon: "/icon.svg" },
          authorizationResultCache: createDefaultAuthorizationResultCache(),
          chain: "solana:devnet",
          onWalletNotFound: createDefaultWalletNotFoundHandler(),
        }),
      );
    return list;
  }, []);
  // RPC: NEXT_PUBLIC_RPC_URL, else our /api/rpc proxy (computed on the client; SSR gets a placeholder).
  const [endpoint] = useState(browserRpcUrl);
  return (
    <ConnectionProvider endpoint={endpoint} config={{ commitment: "confirmed", disableRetryOnRateLimit: true }}>
      <WalletProvider wallets={wallets} autoConnect>
        <WalletModalProvider>
          <TraderProvider endpoint={endpoint}>
            <ConnectProvider>{children}</ConnectProvider>
          </TraderProvider>
        </WalletModalProvider>
      </WalletProvider>
    </ConnectionProvider>
  );
}

// ---------- trader identity (wallet or burner) + on-chain balances ----------

export interface FundingLog {
  kind: "mUSDC" | "SOL";
  ok: boolean;
  text: string;
  signature?: string;
}

interface TraderCtx {
  connection: Connection;
  address: string | null;
  kind: "wallet" | "burner" | null;
  burner: Burner | null;
  signer: TxSigner | null;
  /** SOL / mUSDC / token balances of the active address, from chain. */
  portfolio: Portfolio | null;
  busy: boolean;
  fundingLog: FundingLog[];
  /** One-click onboarding progress ("Play with free practice money"); `notice` says where the money came from. */
  onboarding: OnboardingState;
  /**
   * Create the practice account (burner) if needed, then add practice money (Spark faucet, else Solding's smaller
   * fallback) and fee credits (/api/sponsor) for whatever is missing; the fee step runs even if no money came.
   * Also used as "Try again" / top-up for an existing practice account.
   * Resolves true when the account is ready to bet.
   */
  startPractice: () => Promise<boolean>;
  dismissOnboarding: () => void;
  /** Same as startPractice (kept for compatibility). */
  startBurner: () => Promise<void>;
  endBurner: () => void;
  /** Faucet mUSDC (else Solding's fallback) + sponsor SOL for the active address (burner or wallet). */
  topUp: (what?: { sol?: boolean; musdc?: boolean }) => Promise<void>;
  refresh: () => Promise<void>;
}

const Ctx = createContext<TraderCtx | null>(null);

const usd0 = (x: number) => `$${Math.round(x).toLocaleString("en-US")}`;

function TraderProvider({ children, endpoint }: { children: ReactNode; endpoint: string }) {
  const { publicKey, signTransaction } = useWallet();
  const connection = useMemo(() => makeConnection(endpoint), [endpoint]);
  const [burner, setBurner] = useState<Burner | null>(null);
  const [portfolio, setPortfolio] = useState<Portfolio | null>(null);
  const [busy, setBusy] = useState(false);
  const [fundingLog, setFundingLog] = useState<FundingLog[]>([]);
  const [onboarding, setOnboarding] = useState<OnboardingState>(ONBOARDING_IDLE);
  const onboardingRun = useRef(false);

  useEffect(() => setBurner(loadBurner()), []);

  const walletAddr = publicKey?.toBase58() ?? null;
  const kind = walletAddr ? "wallet" : burner ? "burner" : null;
  const address = walletAddr ?? burner?.publicKey ?? null;

  const signer = useMemo<TxSigner | null>(() => {
    if (publicKey && signTransaction) return { publicKey, signTransaction: (tx: Transaction) => signTransaction(tx) };
    if (burner) return keypairSigner(burnerKeypair(burner));
    return null;
  }, [publicKey, signTransaction, burner]);

  const refresh = useCallback(async () => {
    if (!address) return setPortfolio(null);
    try {
      setPortfolio(await fetchPortfolio(connection, new PublicKey(address)));
    } catch {
      /* keep the last value on RPC hiccups */
    }
  }, [address, connection]);

  useEffect(() => {
    setPortfolio(null);
    refresh();
    if (!address) return;
    const t = setInterval(() => document.visibilityState === "visible" && refresh(), 30_000);
    return () => clearInterval(t);
  }, [address, refresh]);

  /** Add what's missing to `addr` (Spark faucet, else Solding's fallback; fee SOL), log it, and explain the result. */
  const runFunding = useCallback(
    async (addr: string, need: { usdc: boolean; sol: boolean }, onStep?: (step: 2 | 3) => void): Promise<FundingVerdict> => {
      const o = await fundAccount(addr, need, onStep);
      const v = fundingVerdict(o);
      const fail = (e: FriendlyError) => e.title + (e.detail ? ` (${e.detail})` : "");
      const logs: FundingLog[] = [];
      if (o.needUsdc) {
        if (v.usdcSource === "spark" && o.spark?.ok)
          logs.push({ kind: "mUSDC", ok: true, text: `+${usd0(v.usdcAdded)} play money from Spark's faucet`, signature: o.spark.signature });
        else if (v.usdcSource === "solding" && o.sponsor?.ok)
          logs.push({ kind: "mUSDC", ok: true, text: `+${usd0(v.usdcAdded)} play money from Solding (Spark's faucet is busy)`, signature: o.sponsor.signature });
        else if (v.error && v.errorStep === 2) logs.push({ kind: "mUSDC", ok: false, text: fail(v.error) });
      }
      if (o.needSol && o.sponsor) {
        if (v.solAdded > 0 && o.sponsor.ok) logs.push({ kind: "SOL", ok: true, text: `+${v.solAdded} devnet SOL for fees from Solding`, signature: o.sponsor.signature });
        else if (v.error && v.errorStep === 3) logs.push({ kind: "SOL", ok: false, text: fail(v.error) });
      }
      setFundingLog(logs);
      return v;
    },
    [],
  );

  const startPractice = useCallback(async (): Promise<boolean> => {
    if (onboardingRun.current) return false;
    onboardingRun.current = true;
    setBusy(true);
    setOnboarding({ phase: "running", step: 1, error: null, notice: null });
    try {
      // Step 1: practice account (instant, kept in this browser).
      let b = burner;
      let before: Portfolio | null = null;
      if (!b) {
        b = newBurner();
        setBurner(b);
        await new Promise((r) => setTimeout(r, 400)); // let the user see step 1
      } else {
        before = await fetchPortfolio(connection, new PublicKey(b.publicKey)).catch(() => null);
      }
      const owner = new PublicKey(b.publicKey);

      // Step 2: practice money (Spark faucet from the browser: the visitor's own IP quota; else Solding's fallback).
      // Step 3: fee credits (devnet SOL from our sponsor). Always runs, even if no practice money came.
      const v = await runFunding(
        b.publicKey,
        { usdc: !before || before.usdc < MIN_USDC, sol: !before || before.sol < MIN_SOL },
        (step) => setOnboarding({ phase: "running", step, error: null, notice: null }),
      );
      // Read the new balances now and once more a few seconds later (faucet tx may land after its reply).
      fetchPortfolio(connection, owner).then(setPortfolio, () => {});
      setTimeout(() => fetchPortfolio(connection, owner).then(setPortfolio, () => {}), 4000);
      if (v.error) {
        setOnboarding({ phase: "error", step: v.errorStep, error: v.error, notice: null });
        return false;
      }
      setOnboarding({ phase: "done", step: 3, error: null, notice: v.notice });
      return true;
    } catch (e) {
      setOnboarding({
        phase: "error",
        step: 1,
        error: {
          title: "Setup didn't finish",
          message: "Something went wrong. Try again in a moment.",
          detail: e instanceof Error ? e.message : String(e),
          retryable: true,
        },
        notice: null,
      });
      return false;
    } finally {
      onboardingRun.current = false;
      setBusy(false);
    }
  }, [burner, connection, runFunding]);

  const startBurner = useCallback(async () => {
    await startPractice();
  }, [startPractice]);

  const dismissOnboarding = useCallback(() => setOnboarding(ONBOARDING_IDLE), []);

  const topUp = useCallback(
    async (what?: { sol?: boolean; musdc?: boolean }) => {
      if (!address) return;
      setBusy(true);
      try {
        await runFunding(address, { usdc: what?.musdc !== false, sol: what?.sol !== false });
        await refresh();
      } finally {
        setBusy(false);
      }
    },
    [address, runFunding, refresh],
  );

  // After funding a new burner, refresh once the faucet tx has landed.
  useEffect(() => {
    if (fundingLog.length) refresh();
  }, [fundingLog, refresh]);

  const endBurner = useCallback(() => {
    if (!confirm("Leave this practice account? Its bets stay recorded, but you won't be able to use it again from this browser.")) return;
    saveBurner(null);
    setBurner(null);
    setFundingLog([]);
    setOnboarding(ONBOARDING_IDLE);
  }, []);

  const value = useMemo<TraderCtx>(
    () => ({
      connection,
      address,
      kind,
      burner,
      signer,
      portfolio,
      busy,
      fundingLog,
      onboarding,
      startPractice,
      dismissOnboarding,
      startBurner,
      endBurner,
      topUp,
      refresh,
    }),
    [connection, address, kind, burner, signer, portfolio, busy, fundingLog, onboarding, startPractice, dismissOnboarding, startBurner, endBurner, topUp, refresh],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useTrader(): TraderCtx {
  const c = useContext(Ctx);
  if (!c) throw new Error("useTrader outside Providers");
  return c;
}

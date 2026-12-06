"use client";

import { ConnectionProvider, WalletProvider, useWallet } from "@solana/wallet-adapter-react";
import { WalletModalProvider } from "@solana/wallet-adapter-react-ui";
import { SolflareWalletAdapter } from "@solana/wallet-adapter-solflare";
import { PublicKey, type Connection, type Transaction } from "@solana/web3.js";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { burnerKeypair, claimMusdc, claimSol, loadBurner, newBurner, saveBurner, type Burner } from "@/lib/burner";
import { browserRpcUrl, makeConnection } from "@/lib/rpc";
import { fetchPortfolio, keypairSigner, type Portfolio, type TxSigner } from "@/lib/trade";
import { MIN_SOL, MIN_USDC, ONBOARDING_IDLE, faucetFailure, sponsorFailure, type OnboardingState } from "@/lib/onboarding";
import "@solana/wallet-adapter-react-ui/styles.css";

export function Providers({ children }: { children: ReactNode }) {
  // Solflare explicitly; every Wallet Standard wallet (Phantom, Backpack, Solflare extension…) is auto-detected.
  const wallets = useMemo(() => [new SolflareWalletAdapter()], []);
  // RPC: NEXT_PUBLIC_RPC_URL, else our /api/rpc proxy (computed on the client; SSR gets a placeholder).
  const [endpoint] = useState(browserRpcUrl);
  return (
    <ConnectionProvider endpoint={endpoint} config={{ commitment: "confirmed", disableRetryOnRateLimit: true }}>
      <WalletProvider wallets={wallets} autoConnect>
        <WalletModalProvider>
          <TraderProvider endpoint={endpoint}>{children}</TraderProvider>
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
  /** One-click onboarding progress ("Play with $1,000 practice money"). */
  onboarding: OnboardingState;
  /**
   * Create the practice account (burner) if needed, then add practice money (Spark faucet) and fee credits
   * (/api/sponsor) for whatever is missing. Also used as "Try again" / top-up for an existing practice account.
   * Resolves true when the account is ready to bet.
   */
  startPractice: () => Promise<boolean>;
  dismissOnboarding: () => void;
  /** Same as startPractice (kept for compatibility). */
  startBurner: () => Promise<void>;
  endBurner: () => void;
  /** Faucet mUSDC + sponsor SOL for the active address (burner or wallet). */
  topUp: (what?: { sol?: boolean; musdc?: boolean }) => Promise<void>;
  refresh: () => Promise<void>;
}

const Ctx = createContext<TraderCtx | null>(null);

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

  const fund = useCallback(
    async (addr: string, what: { sol?: boolean; musdc?: boolean } = { sol: true, musdc: true }) => {
      const jobs: Promise<FundingLog>[] = [];
      if (what.musdc !== false)
        jobs.push(
          claimMusdc(addr).then((r) =>
            r.ok
              ? { kind: "mUSDC", ok: true, text: `+${r.amount.toLocaleString("en-US")} mUSDC from Spark's faucet`, signature: r.signature }
              : { kind: "mUSDC", ok: false, text: r.error },
          ),
        );
      if (what.sol !== false)
        jobs.push(
          claimSol(addr).then((r) =>
            r.ok ? { kind: "SOL", ok: true, text: `+${r.amount} devnet SOL from Solding's sponsor`, signature: r.signature } : { kind: "SOL", ok: false, text: r.error },
          ),
        );
      const logs = await Promise.all(jobs);
      setFundingLog(logs);
    },
    [],
  );

  const startPractice = useCallback(async (): Promise<boolean> => {
    if (onboardingRun.current) return false;
    onboardingRun.current = true;
    setBusy(true);
    setOnboarding({ phase: "running", step: 1, error: null });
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
      const logs: FundingLog[] = [];

      // Step 2: practice money (Spark faucet, called from the browser: the visitor's own IP quota).
      if (!before || before.usdc < MIN_USDC) {
        setOnboarding({ phase: "running", step: 2, error: null });
        const r = await claimMusdc(owner);
        if (!r.ok) {
          logs.push({ kind: "mUSDC", ok: false, text: r.error });
          setFundingLog(logs);
          setOnboarding({ phase: "error", step: 2, error: faucetFailure(r) });
          return false;
        }
        logs.push({ kind: "mUSDC", ok: true, text: `+${r.amount.toLocaleString("en-US")} practice money`, signature: r.signature });
      }

      // Step 3: fee credits (devnet SOL from our sponsor).
      if (!before || before.sol < MIN_SOL) {
        setOnboarding({ phase: "running", step: 3, error: null });
        const r = await claimSol(owner);
        if (!r.ok) {
          const fail = sponsorFailure(r);
          if (fail) {
            logs.push({ kind: "SOL", ok: false, text: r.error });
            setFundingLog(logs);
            setOnboarding({ phase: "error", step: 3, error: fail });
            return false;
          }
        } else logs.push({ kind: "SOL", ok: true, text: "Fees covered by Solding", signature: r.signature });
      }

      setFundingLog(logs);
      setOnboarding({ phase: "done", step: 3, error: null });
      // Read the new balances now and once more a few seconds later (faucet tx may land after its reply).
      fetchPortfolio(connection, owner).then(setPortfolio, () => {});
      setTimeout(() => fetchPortfolio(connection, owner).then(setPortfolio, () => {}), 4000);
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
      });
      return false;
    } finally {
      onboardingRun.current = false;
      setBusy(false);
    }
  }, [burner, connection]);

  const startBurner = useCallback(async () => {
    await startPractice();
  }, [startPractice]);

  const dismissOnboarding = useCallback(() => setOnboarding(ONBOARDING_IDLE), []);

  const topUp = useCallback(
    async (what?: { sol?: boolean; musdc?: boolean }) => {
      if (!address) return;
      setBusy(true);
      try {
        await fund(address, what);
        await refresh();
      } finally {
        setBusy(false);
      }
    },
    [address, fund, refresh],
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

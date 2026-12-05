"use client";

import { ConnectionProvider, WalletProvider, useWallet } from "@solana/wallet-adapter-react";
import { WalletModalProvider } from "@solana/wallet-adapter-react-ui";
import { SolflareWalletAdapter } from "@solana/wallet-adapter-solflare";
import { clusterApiUrl } from "@solana/web3.js";
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { createBurner, loadBurner, saveBurner, type Burner } from "@/lib/burner";
import type { Side, TradeResult } from "@/lib/trade";
import "@solana/wallet-adapter-react-ui/styles.css";

const RPC = process.env.NEXT_PUBLIC_RPC_URL || clusterApiUrl("devnet");

export function Providers({ children }: { children: ReactNode }) {
  // Solflare explicitly; every Wallet Standard wallet (Phantom, Backpack, Solflare extension…) is auto-detected.
  const wallets = useMemo(() => [new SolflareWalletAdapter()], []);
  return (
    <ConnectionProvider endpoint={RPC}>
      <WalletProvider wallets={wallets} autoConnect>
        <WalletModalProvider>
          <TraderProvider>{children}</TraderProvider>
        </WalletModalProvider>
      </WalletProvider>
    </ConnectionProvider>
  );
}

// ---------- trader identity (wallet or burner) + local positions ----------

export interface Position {
  YES: number;
  NO: number;
  costUsdc: number;
}

interface TraderCtx {
  address: string | null;
  kind: "wallet" | "burner" | null;
  burner: Burner | null;
  busy: boolean;
  startBurner: () => Promise<void>;
  endBurner: () => void;
  positions: Record<string, Position>;
  recordTrade: (marketId: string, r: TradeResult) => void;
}

const Ctx = createContext<TraderCtx | null>(null);
const POS_KEY = "solding.positions.v1";

function TraderProvider({ children }: { children: ReactNode }) {
  const { publicKey } = useWallet();
  const [burner, setBurner] = useState<Burner | null>(null);
  const [positions, setPositions] = useState<Record<string, Position>>({});
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setBurner(loadBurner());
    try {
      setPositions(JSON.parse(localStorage.getItem(POS_KEY) || "{}"));
    } catch {}
  }, []);

  const startBurner = useCallback(async () => {
    setBusy(true);
    try {
      setBurner(await createBurner());
    } finally {
      setBusy(false);
    }
  }, []);

  const endBurner = useCallback(() => {
    saveBurner(null);
    setBurner(null);
  }, []);

  const walletAddr = publicKey?.toBase58() ?? null;
  const kind = walletAddr ? "wallet" : burner ? "burner" : null;

  const recordTrade = useCallback(
    (marketId: string, r: TradeResult) => {
      setPositions((prev) => {
        const p = prev[marketId] ?? { YES: 0, NO: 0, costUsdc: 0 };
        const next = { ...prev, [marketId]: { ...p, [r.side]: p[r.side as Side] + r.shares, costUsdc: p.costUsdc + r.amountUsdc } };
        localStorage.setItem(POS_KEY, JSON.stringify(next));
        return next;
      });
      if (kind === "burner" && burner) {
        const b = { ...burner, musdc: Math.max(0, burner.musdc - r.amountUsdc) };
        saveBurner(b);
        setBurner(b);
      }
    },
    [kind, burner],
  );

  const value = useMemo<TraderCtx>(
    () => ({ address: walletAddr ?? burner?.publicKey ?? null, kind, burner, busy, startBurner, endBurner, positions, recordTrade }),
    [walletAddr, burner, kind, busy, startBurner, endBurner, positions, recordTrade],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useTrader(): TraderCtx {
  const c = useContext(Ctx);
  if (!c) throw new Error("useTrader outside Providers");
  return c;
}

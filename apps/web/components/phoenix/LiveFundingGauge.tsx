"use client";
// <FundingGauge> fed by the shared live Phoenix store (./MarketTicker): shows exactly the funding number the ticker
// strip shows, so one screen never carries two different "now" values. Server value until the first live read.
import type { ReactNode } from "react";
import { apr as aprText, fundingLevel } from "@/lib/format";
import type { Asset } from "@/lib/types";
import { FundingGauge, LEVEL } from "../FundingGauge";
import { useLiveFundingApr } from "./MarketTicker";

export function LiveFundingGauge({
  asset,
  initialApr,
  avg24hApr,
  label,
  sub,
  compact,
}: {
  asset: Asset;
  /** Server-rendered funding (APR fraction), shown until the live store answers. */
  initialApr: number | null;
  /** Optional 24 h average appended to the default sub line. */
  avg24hApr?: number | null;
  label?: ReactNode;
  /** Overrides the default sub line (level words for the live value). */
  sub?: ReactNode;
  compact?: boolean;
}) {
  const apr = useLiveFundingApr(asset, initialApr);
  const line =
    sub ??
    (apr === null
      ? "no data right now"
      : `${LEVEL[fundingLevel(apr)].line}${avg24hApr != null ? ` · 24h avg ${aprText(avg24hApr)}` : ""}`);
  return <FundingGauge apr={apr} label={label} sub={line} compact={compact} />;
}

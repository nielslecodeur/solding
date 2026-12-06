"use client";

import { useSyncExternalStore } from "react";
import { localTime, utc } from "@/lib/format";

const noop = () => () => {};

/** Time in the user's timezone ("tomorrow 18:00"), UTC on hover. Server render (and hydration) shows UTC. */
export function LocalTime({ ts, className }: { ts: number; className?: string }) {
  const client = useSyncExternalStore(
    noop,
    () => true,
    () => false,
  );
  return (
    <time dateTime={new Date(ts * 1000).toISOString()} title={utc(ts)} className={className}>
      {client ? localTime(ts) : utc(ts)}
    </time>
  );
}

/** "your time" hint, client-only so the server never claims a UTC string is local. */
export function YourTime() {
  const client = useSyncExternalStore(
    noop,
    () => true,
    () => false,
  );
  return <span className="text-zinc-500">{client ? " your time" : ""}</span>;
}

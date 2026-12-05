// SERVER-ONLY tiny in-memory cache: TTL, in-flight dedupe, serve stale on error. Per server instance (on Vercel,
// per warm function instance), which is enough to respect venue + RPC rate limits for a demo.
interface Entry<T> {
  at: number;
  value?: T;
  inflight?: Promise<T>;
}
const store = new Map<string, Entry<unknown>>();

export async function cached<T>(key: string, ttlMs: number, fn: () => Promise<T>): Promise<T> {
  if (store.size > 2000) store.clear();
  const e = store.get(key) as Entry<T> | undefined;
  const now = Date.now();
  if (e && "value" in e && e.value !== undefined && now - e.at < ttlMs) return e.value;
  if (e?.inflight) return e.inflight;
  const p = fn()
    .then((v) => {
      store.set(key, { at: Date.now(), value: v });
      return v;
    })
    .catch((err) => {
      const prev = store.get(key) as Entry<T> | undefined;
      if (prev && prev.value !== undefined) {
        store.set(key, { at: prev.at, value: prev.value }); // keep stale value, retry next call
        return prev.value;
      }
      store.delete(key);
      throw err;
    });
  store.set(key, { ...(e ?? { at: 0 }), inflight: p });
  return p;
}


/**
 * Stale-while-revalidate for slow, non-essential data (e.g. volume scans): returns the last value at once (even
 * stale) and refreshes in the background; with no value yet, waits at most `waitMs`, then returns `fallback`.
 */
export async function swr<T>(key: string, ttlMs: number, fn: () => Promise<T>, waitMs: number, fallback: T): Promise<T> {
  const e = store.get(key) as Entry<T> | undefined;
  const p = cached(key, ttlMs, fn).catch(() => fallback);
  if (e && e.value !== undefined) return e.value;
  return Promise.race([p, new Promise<T>((r) => setTimeout(() => r(fallback), waitMs))]);
}

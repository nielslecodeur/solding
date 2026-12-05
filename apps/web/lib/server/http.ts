// SERVER-ONLY polite HTTP for the venue APIs (same policy as packages/funding/src/http.ts): timeout, retry on
// 429/5xx/network with backoff (honors retry-after), small gap between calls.
const GAP_MS = 150;
let last = 0;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function fetchJson<T = unknown>(url: string, init?: RequestInit, tries = 3): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    const wait = last + GAP_MS - Date.now();
    if (wait > 0) await sleep(wait);
    last = Date.now();
    try {
      const res = await fetch(url, {
        ...init,
        cache: "no-store", // we cache ourselves (lib/server/cache.ts)
        headers: { "content-type": "application/json", "user-agent": "solding-web/0.1", ...init?.headers },
        signal: AbortSignal.timeout(15_000),
      });
      if (res.ok) return (await res.json()) as T;
      const body = (await res.text()).slice(0, 200);
      const retryable = res.status === 429 || res.status >= 500;
      if (!retryable || attempt >= tries) throw new Error(`HTTP ${res.status} ${url}: ${body}`);
      const ra = Number(res.headers.get("retry-after"));
      await sleep(Number.isFinite(ra) && ra > 0 ? Math.min(ra, 10) * 1000 : 700 * 2 ** attempt);
    } catch (e) {
      if (attempt >= tries || (e instanceof Error && e.message.startsWith("HTTP "))) throw e;
      await sleep(700 * 2 ** attempt);
    }
  }
}

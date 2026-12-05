// Minimal polite HTTP: timeout, retry on 429/5xx/network with backoff, small gap between calls.

const GAP_MS = 250; // all three venues allow far more than 4 req/s; we stay well below.
let last = 0;

export async function fetchJson<T = unknown>(url: string, init?: RequestInit, tries = 4): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    const wait = last + GAP_MS - Date.now();
    if (wait > 0) await sleep(wait);
    last = Date.now();
    try {
      const res = await fetch(url, {
        ...init,
        headers: { "content-type": "application/json", "user-agent": "solding-funding/0.1", ...init?.headers },
        signal: AbortSignal.timeout(20_000),
      });
      if (res.ok) return (await res.json()) as T;
      const body = (await res.text()).slice(0, 200);
      const retryable = res.status === 429 || res.status >= 500;
      if (!retryable || attempt >= tries) throw new Error(`HTTP ${res.status} ${url}: ${body}`);
      const ra = Number(res.headers.get("retry-after"));
      await sleep(Number.isFinite(ra) && ra > 0 ? ra * 1000 : 1000 * 2 ** attempt);
    } catch (e) {
      if (attempt >= tries || (e instanceof Error && e.message.startsWith("HTTP "))) throw e;
      await sleep(1000 * 2 ** attempt);
    }
  }
}

export function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

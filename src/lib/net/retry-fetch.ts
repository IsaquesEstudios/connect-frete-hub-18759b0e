// Tenta de novo, em silêncio, quando a conexão oscila, antes de mostrar erro.
// Falha de rede: todas as chamadas. Erro 502/503/504: só leituras (evita gravar em dobro).
const RETRY_DELAYS_MS = [1000, 2000, 4000];
const RETRYABLE_STATUS = new Set([502, 503, 504]);

function waitMs(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitUntilOnline(maxMs: number) {
  if (typeof navigator === "undefined" || navigator.onLine !== false) return;
  const start = Date.now();
  while (navigator.onLine === false && Date.now() - start < maxMs) await waitMs(500);
}

export async function fetchWithRetry(
  input: RequestInfo | URL,
  init: RequestInit = {},
  baseFetch: typeof fetch = fetch,
): Promise<Response> {
  const method = (init.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase();
  const isRead = method === "GET" || method === "HEAD";
  // Um Request com corpo só pode ser lido uma vez; nesse caso não repetimos.
  const reusable = !(input instanceof Request && input.body);
  for (let attempt = 0; ; attempt++) {
    const canRetry = reusable && attempt < RETRY_DELAYS_MS.length && !init.signal?.aborted;
    try {
      const res = await baseFetch(input, init);
      if (isRead && canRetry && RETRYABLE_STATUS.has(res.status)) {
        await waitMs(RETRY_DELAYS_MS[attempt]);
        continue;
      }
      return res;
    } catch (err) {
      const aborted = err instanceof DOMException && err.name === "AbortError";
      if (aborted || !canRetry) throw err;
      await waitUntilOnline(15000);
      await waitMs(RETRY_DELAYS_MS[attempt]);
    }
  }
}

function urlOf(input: RequestInfo | URL): string {
  if (typeof input === "string") return input;
  if (input instanceof URL) return input.href;
  return input.url;
}

let installed = false;
/** Aplica a nova tentativa a todo fetch do banco do site e das funções do servidor. */
export function installRetryFetch(dbUrl: string) {
  if (installed || typeof globalThis.fetch !== "function") return;
  installed = true;
  const original = globalThis.fetch.bind(globalThis);
  globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
    const url = urlOf(input);
    if (url.startsWith(dbUrl) || url.includes("/_serverFn/")) {
      return fetchWithRetry(input, init, original);
    }
    return original(input, init);
  }) as typeof fetch;
}

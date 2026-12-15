// External Supabase client (blyx project).
// Bypasses the Lovable Cloud auto-generated client and points every data/auth
// call at the external Supabase project configured via EXT_SUPABASE_* secrets.
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { EXT_SUPABASE_URL, EXT_SUPABASE_PUBLISHABLE_KEY } from "./external-config";

function isNewSupabaseApiKey(value: string): boolean {
  return value.startsWith("sb_publishable_") || value.startsWith("sb_secret_");
}

function createExternalFetch(key: string): typeof fetch {
  return (input, init) => {
    const headers = new Headers(
      typeof Request !== "undefined" && input instanceof Request ? input.headers : undefined,
    );
    if (init?.headers) {
      new Headers(init.headers).forEach((v, k) => headers.set(k, v));
    }
    if (isNewSupabaseApiKey(key) && headers.get("Authorization") === `Bearer ${key}`) {
      headers.delete("Authorization");
    }
    headers.set("apikey", key);
    return fetchWithRetry(input, { ...init, headers });
  };
}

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

// Tenta de novo, em silêncio, quando a conexão oscila, antes de mostrar erro.
// Falha de rede: todas as chamadas. Erro 502/503/504: só leituras (evita gravar em dobro).
async function fetchWithRetry(input: RequestInfo | URL, init: RequestInit): Promise<Response> {
  const method = (init.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase();
  const isRead = method === "GET" || method === "HEAD";
  for (let attempt = 0; ; attempt++) {
    if (init.signal?.aborted) return fetch(input, init);
    try {
      const res = await fetch(input, init);
      if (isRead && RETRYABLE_STATUS.has(res.status) && attempt < RETRY_DELAYS_MS.length) {
        await waitMs(RETRY_DELAYS_MS[attempt]);
        continue;
      }
      return res;
    } catch (err) {
      const aborted = err instanceof DOMException && err.name === "AbortError";
      if (aborted || attempt >= RETRY_DELAYS_MS.length) throw err;
      await waitUntilOnline(15000);
      await waitMs(RETRY_DELAYS_MS[attempt]);
    }
  }
}

function createExternalClient() {
  return createClient(EXT_SUPABASE_URL, EXT_SUPABASE_PUBLISHABLE_KEY, {
    global: { fetch: createExternalFetch(EXT_SUPABASE_PUBLISHABLE_KEY) },
    auth: {
      storage: typeof window !== "undefined" ? window.localStorage : undefined,
      persistSession: true,
      autoRefreshToken: true,
      storageKey: "ext-sb-auth-token",
    },
  });
}

let _client: ReturnType<typeof createExternalClient> | undefined;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const supabase = new Proxy({} as SupabaseClient<any, "public", any>, {
  get(_t, prop, receiver) {
    if (!_client) _client = createExternalClient();
    return Reflect.get(_client, prop, receiver);
  },
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
}) as unknown as SupabaseClient<any, "public", any>;

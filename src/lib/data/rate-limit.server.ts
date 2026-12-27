import { getRequest } from "@tanstack/react-start/server";

const hits = new Map<string, number[]>();
const WINDOW_MS = 10 * 60 * 1000;

/**
 * Limite simples por IP para funções públicas (sem login). Fica na memória do
 * servidor, o que basta para uma única instância no Coolify.
 */
export function overRateLimit(bucket: string, max: number, now = Date.now()): boolean {
  // O proxy acrescenta o endereço real no fim da lista; o começo pode ser forjado.
  const forwarded = getRequest()?.headers.get("x-forwarded-for") ?? "";
  const ip = forwarded.split(",").pop()?.trim();
  if (!ip) return false;
  if (hits.size > 5000) {
    for (const [k, times] of hits) {
      if ((times[times.length - 1] ?? 0) <= now - WINDOW_MS) hits.delete(k);
    }
  }
  const key = `${bucket}:${ip}`;
  const recent = (hits.get(key) ?? []).filter((t) => t > now - WINDOW_MS);
  if (recent.length >= max) {
    hits.set(key, recent);
    return true;
  }
  recent.push(now);
  hits.set(key, recent);
  return false;
}

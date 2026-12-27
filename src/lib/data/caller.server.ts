import { getRequest } from "@tanstack/react-start/server";
import { EXT_SUPABASE_URL } from "@/integrations/supabase/external-config";
import type { Account } from "@/lib/auth/permissions";

export function requireServiceKey(): string {
  const key = process.env.EXT_SUPABASE_SERVICE_ROLE_KEY;
  if (!key) throw new Error("Configuração do servidor ausente (EXT_SUPABASE_SERVICE_ROLE_KEY).");
  return key;
}

export function serviceHeaders(key: string): Record<string, string> {
  const headers: Record<string, string> = { apikey: key };
  if (!key.startsWith("sb_secret_")) headers.Authorization = `Bearer ${key}`;
  return headers;
}

export async function readAccount(key: string, id: string) {
  const res = await fetch(
    `${EXT_SUPABASE_URL}/rest/v1/profiles?id=eq.${encodeURIComponent(id)}&select=id,type,active`,
    { headers: serviceHeaders(key) },
  );
  if (!res.ok) throw new Error("Não foi possível validar o perfil.");
  const rows = (await res.json()) as Array<Account & { active: boolean | null }>;
  return rows[0] ?? null;
}

/** Identifica quem fez a chamada pelo token da sessão, sem confiar em nada enviado no corpo. */
export async function requireAuthUserId(key: string, fallbackToken?: string): Promise<string> {
  const authHeader = getRequest()?.headers.get("authorization") ?? "";
  const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : (fallbackToken ?? "");
  if (!token) throw new Error("Sessão inválida. Faça login novamente.");
  const res = await fetch(`${EXT_SUPABASE_URL}/auth/v1/user`, {
    headers: { apikey: key, Authorization: `Bearer ${token}` },
  });
  const user = res.ok ? ((await res.json()) as { id?: string }) : {};
  if (!user.id) throw new Error("Sessão inválida. Faça login novamente.");
  return user.id;
}

export async function requireActiveCaller(key: string, fallbackToken?: string): Promise<Account> {
  const account = await readAccount(key, await requireAuthUserId(key, fallbackToken));
  if (!account) throw new Error("Perfil não encontrado. Faça login novamente.");
  if (account.active === false) throw new Error("Sua conta está desativada.");
  return account;
}

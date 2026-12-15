import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { z } from "zod";
import { EXT_SUPABASE_URL } from "@/integrations/supabase/external-config";
import { entregaSchema, sameEntregaContent, type EntregaFields } from "@/lib/entregas-parse";
import { canEditEntrega, canManageEntregaStatus, entregaActivePatch, entregaExpirationCutoff, entregaVisibilityQuery } from "@/lib/entregas-status";

export type Entrega = {
  id: string;
  estado_origem: string;
  cidade_origem: string;
  estado_destino: string;
  cidade_destino: string;
  veiculo: string;
  carroceria: string;
  codigo: string;
  valor: string;
  forma_pagamento: string;
  peso: string;
  material: string;
  contato_whatsapp?: boolean | null;
  contato_sistema?: boolean | null;
  created_by?: string | null;
  created_at: string;
  active: boolean;
};

export type EntregaContato = { id: string; name: string; whatsapp: string; type: string };

function serviceKey(): string {
  const key = process.env["EXT_SUPABASE_SERVICE_ROLE_KEY"];
  if (!key) throw new Error("Configuração do servidor ausente: EXT_SUPABASE_SERVICE_ROLE_KEY.");
  return key;
}

function headers(key: string): Record<string, string> {
  return { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" };
}

async function readError(res: Response): Promise<string> {
  const text = await res.text().catch(() => "");
  try {
    const p = JSON.parse(text) as { message?: string };
    return p.message ?? text;
  } catch {
    return text || `Erro ${res.status}`;
  }
}

async function requireUser(key: string, fallbackToken?: string): Promise<{ id: string; type: string }> {
  const authHeader = getRequest()?.headers.get("authorization") ?? "";
  const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : (fallbackToken ?? "");
  if (!token) throw new Error("Sessão inválida. Faça login novamente.");
  const userRes = await fetch(`${EXT_SUPABASE_URL}/auth/v1/user`, {
    headers: { apikey: key, Authorization: `Bearer ${token}` },
  });
  if (!userRes.ok) throw new Error("Sessão inválida. Faça login novamente.");
  const authUser = (await userRes.json()) as { id?: string };
  if (!authUser.id) throw new Error("Sessão inválida. Faça login novamente.");
  const res = await fetch(
    `${EXT_SUPABASE_URL}/rest/v1/profiles?id=eq.${encodeURIComponent(authUser.id)}&select=type,active&limit=1`,
    { headers: headers(key) },
  );
  const rows = res.ok ? ((await res.json()) as { type: string; active: boolean | null }[]) : [];
  const p = rows[0];
  if (!p) throw new Error("Perfil do usuário não encontrado.");
  if (p.active === false) throw new Error("Sua conta está desativada.");
  return { id: authUser.id, type: p.type };
}

async function requireAdmin(key: string, token?: string) {
  const p = await requireUser(key, token);
  if (p.type !== "admin" && p.type !== "colaborador")
    throw new Error("Apenas o administrador ou a equipe de apoio pode cadastrar ou alterar entregas.");
  return p;
}

/** Garante que a equipe de apoio só altere as entregas que ela mesma criou. */
async function requireOwnEntrega(key: string, me: { id: string; type: string }, id: string): Promise<void> {
  const res = await fetch(`${EXT_SUPABASE_URL}/rest/v1/entregas?id=eq.${encodeURIComponent(id)}&select=created_by&limit=1`, {
    headers: headers(key),
  });
  if (!res.ok) throw new Error(`Não foi possível verificar a entrega. ${await readError(res)}`);
  const row = ((await res.json()) as { created_by: string | null }[])[0];
  if (!row) throw new Error("Entrega não encontrada.");
  if (!canEditEntrega(me, row)) throw new Error("Você só pode alterar as entregas que você cadastrou.");
}

async function expireEntregas(key: string): Promise<void> {
  const cutoff = encodeURIComponent(entregaExpirationCutoff());
  const res = await fetch(`${EXT_SUPABASE_URL}/rest/v1/entregas?active=eq.true&created_at=lte.${cutoff}`, {
    method: "PATCH",
    headers: headers(key),
    body: JSON.stringify({ active: false }),
  });
  if (!res.ok) throw new Error(`Não foi possível atualizar as entregas vencidas. ${await readError(res)}`);
}

async function readEntregas(key: string, query: string): Promise<Entrega[]> {
  const result: Entrega[] = [];
  for (let offset = 0; ; offset += 1000) {
    const res = await fetch(`${EXT_SUPABASE_URL}/rest/v1/entregas?select=*&order=created_at.desc,id.asc${query}`, {
      headers: { ...headers(key), "Range-Unit": "items", Range: `${offset}-${offset + 999}` },
    });
    if (!res.ok) throw new Error(`Não foi possível carregar as entregas. ${await readError(res)}`);
    const page = (await res.json()) as Entrega[];
    result.push(...page);
    if (page.length < 1000) return result;
  }
}

async function rejectDuplicateEntrega(key: string, fields: EntregaFields, id?: string): Promise<void> {
  const rows = await readEntregas(key, id ? `&id=neq.${encodeURIComponent(id)}` : "");
  if (rows.some((row) => sameEntregaContent(row, fields))) {
    throw new Error("Já existe uma entrega com todos esses dados. Altere as informações para cadastrar outro frete.");
  }
}

export const listEntregas = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ accessToken: z.string().optional() }).parse(d))
  .handler(async ({ data }) => {
    const key = serviceKey();
    const me = await requireUser(key, data.accessToken);
    await expireEntregas(key);
    return readEntregas(key, entregaVisibilityQuery(me.type));
  });

export const saveEntrega = createServerFn({ method: "POST" })
  .inputValidator((d) =>
    z.object({ accessToken: z.string().optional(), id: z.string().uuid().optional(), entrega: entregaSchema }).parse(d),
  )
  .handler(async ({ data }) => {
    const key = serviceKey();
    const me = await requireAdmin(key, data.accessToken);
    if (data.id) await requireOwnEntrega(key, me, data.id);
    await expireEntregas(key);
    await rejectDuplicateEntrega(key, data.entrega, data.id);
    const url = data.id
      ? `${EXT_SUPABASE_URL}/rest/v1/entregas?id=eq.${data.id}`
      : `${EXT_SUPABASE_URL}/rest/v1/entregas`;
    const res = await fetch(url, {
      method: data.id ? "PATCH" : "POST",
      headers: { ...headers(key), Prefer: "return=representation" },
      body: JSON.stringify(data.id ? data.entrega : { ...data.entrega, created_by: me.id }),
    });
    if (!res.ok) throw new Error(`Não foi possível salvar a entrega. ${await readError(res)}`);
    const rows = (await res.json()) as Entrega[];
    return rows[0] ?? null;
  });

/** Cadastro em massa: blocos repetidos no mesmo envio viram entregas separadas. */
export const saveEntregasBulk = createServerFn({ method: "POST" })
  .inputValidator((d) =>
    z.object({ accessToken: z.string().optional(), entregas: z.array(entregaSchema).min(1).max(200) }).parse(d),
  )
  .handler(async ({ data }) => {
    const key = serviceKey();
    const me = await requireAdmin(key, data.accessToken);
    await expireEntregas(key);
    const existing = await readEntregas(key, "");
    const novas = data.entregas.filter((e) => !existing.some((row) => sameEntregaContent(row, e)));
    const skipped = data.entregas.length - novas.length;
    if (!novas.length) return { created: 0, skipped };
    const lote = crypto.randomUUID();
    const res = await fetch(`${EXT_SUPABASE_URL}/rest/v1/entregas`, {
      method: "POST",
      headers: { ...headers(key), Prefer: "return=minimal" },
      body: JSON.stringify(novas.map((e) => ({ ...e, created_by: me.id, lote }))),
    });
    if (!res.ok) throw new Error(`Não foi possível salvar as entregas. ${await readError(res)}`);
    return { created: novas.length, skipped };
  });

export const deleteEntrega = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ accessToken: z.string().optional(), id: z.string().uuid() }).parse(d))
  .handler(async ({ data }) => {
    const key = serviceKey();
    const me = await requireAdmin(key, data.accessToken);
    await requireOwnEntrega(key, me, data.id);
    const res = await fetch(`${EXT_SUPABASE_URL}/rest/v1/entregas?id=eq.${data.id}`, {
      method: "DELETE",
      headers: headers(key),
    });
    if (!res.ok) throw new Error(`Não foi possível excluir. ${await readError(res)}`);
    return { ok: true };
  });

export const getEntrega = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ accessToken: z.string().optional(), id: z.string().uuid() }).parse(d))
  .handler(async ({ data }) => {
    const key = serviceKey();
    const me = await requireUser(key, data.accessToken);
    await expireEntregas(key);
    const res = await fetch(`${EXT_SUPABASE_URL}/rest/v1/entregas?id=eq.${data.id}&select=*&limit=1${entregaVisibilityQuery(me.type)}`, {
      headers: headers(key),
    });
    if (!res.ok) throw new Error(`Não foi possível carregar a entrega. ${await readError(res)}`);
    const entrega = ((await res.json()) as Entrega[])[0] ?? null;
    if (!entrega) return { entrega: null, contato: null };
    // Quem cadastrou; se não houver registro, usa o administrador.
    const filter = entrega.created_by
      ? `id=eq.${encodeURIComponent(entrega.created_by)}`
      : `type=eq.admin&order=created_at.asc`;
    const pr = await fetch(`${EXT_SUPABASE_URL}/rest/v1/profiles?${filter}&select=id,name,whatsapp,type&limit=1`, {
      headers: headers(key),
    });
    const rows = pr.ok ? ((await pr.json()) as EntregaContato[]) : [];
    const c = rows[0];
    const contato: EntregaContato | null = c
      ? { id: c.id, name: c.name ?? "", whatsapp: c.whatsapp ?? "", type: c.type }
      : null;
    return { entrega, contato };
  });

export const setEntregaActive = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ accessToken: z.string().optional(), id: z.string().uuid(), active: z.boolean() }).parse(d))
  .handler(async ({ data }) => {
    const key = serviceKey();
    const me = await requireUser(key, data.accessToken);
    if (!canManageEntregaStatus(me.type)) throw new Error("Apenas o administrador ou a equipe de apoio pode ativar ou desativar entregas.");
    await requireOwnEntrega(key, me, data.id);
    const res = await fetch(`${EXT_SUPABASE_URL}/rest/v1/entregas?id=eq.${data.id}`, {
      method: "PATCH",
      headers: { ...headers(key), Prefer: "return=representation" },
      body: JSON.stringify(entregaActivePatch(data.active)),
    });
    if (!res.ok) throw new Error(`Não foi possível alterar a situação da entrega. ${await readError(res)}`);
    const entrega = ((await res.json()) as Entrega[])[0];
    if (!entrega) throw new Error("Entrega não encontrada.");
    return entrega;
  });

/** Ativa ou desativa várias entregas de uma vez; a equipe de apoio só alcança as que ela criou. */
export const setEntregasActive = createServerFn({ method: "POST" })
  .inputValidator((d) =>
    z.object({ accessToken: z.string().optional(), ids: z.array(z.string().uuid()).min(1).max(2000), active: z.boolean() }).parse(d),
  )
  .handler(async ({ data }) => {
    const key = serviceKey();
    const me = await requireUser(key, data.accessToken);
    if (!canManageEntregaStatus(me.type)) throw new Error("Apenas o administrador ou a equipe de apoio pode ativar ou desativar entregas.");
    const own = me.type === "admin" ? "" : `&created_by=eq.${encodeURIComponent(me.id)}`;
    const body = JSON.stringify(entregaActivePatch(data.active));
    let updated = 0;
    for (let i = 0; i < data.ids.length; i += 100) {
      const ids = data.ids.slice(i, i + 100).join(",");
      const res = await fetch(`${EXT_SUPABASE_URL}/rest/v1/entregas?id=in.(${ids})${own}&select=id`, {
        method: "PATCH",
        headers: { ...headers(key), Prefer: "return=representation" },
        body,
      });
      if (!res.ok) throw new Error(`Não foi possível alterar a situação das entregas. ${await readError(res)}`);
      updated += ((await res.json()) as { id: string }[]).length;
    }
    return { updated };
  });

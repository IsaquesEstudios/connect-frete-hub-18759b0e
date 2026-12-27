import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { z } from "zod";
import { EXT_SUPABASE_URL } from "@/integrations/supabase/external-config";
import { entregaSchema, sameEntregaContent, type EntregaFields } from "@/lib/entregas-parse";
import { contatoLiberado, parseContatoConfig, resolveContato, type ContatoConfig, type ContatoOpcoes } from "@/lib/entregas-contato";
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

const CONTATO_KEY = "entrega_contato";

async function readContatoConfig(key: string): Promise<ContatoConfig> {
  const res = await fetch(`${EXT_SUPABASE_URL}/rest/v1/app_settings?key=eq.${CONTATO_KEY}&select=value`, {
    headers: headers(key),
  });
  if (res.status === 404) return parseContatoConfig(null); // tabela ainda não criada
  if (!res.ok) throw new Error(`Não foi possível carregar as opções de contato. ${await readError(res)}`);
  return parseContatoConfig(((await res.json()) as { value?: string }[])[0]?.value);
}

/** Só o admin escolhe as formas de contato; da equipe de apoio esses campos são ignorados. */
function writableEntrega(me: { type: string }, e: EntregaFields): Partial<EntregaFields> {
  if (me.type === "admin") return e;
  const { contato_whatsapp: _w, contato_sistema: _s, ...rest } = e;
  return rest;
}

const opcoesSchema = z.object({ whatsapp: z.boolean(), sistema: z.boolean() });

export const getContatoConfig = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ accessToken: z.string().optional() }).parse(d))
  .handler(async ({ data }) => {
    const key = serviceKey();
    const me = await requireUser(key, data.accessToken);
    if (me.type !== "admin") throw new Error("Apenas o administrador pode ver esta configuração.");
    return readContatoConfig(key);
  });

export const saveContatoConfig = createServerFn({ method: "POST" })
  .inputValidator((d) =>
    z.object({
      accessToken: z.string().optional(),
      config: z.object({ motorista: opcoesSchema, empresa: opcoesSchema, colaborador: opcoesSchema }),
    }).parse(d),
  )
  .handler(async ({ data }) => {
    const key = serviceKey();
    const me = await requireUser(key, data.accessToken);
    if (me.type !== "admin") throw new Error("Apenas o administrador pode alterar as opções de contato.");
    const res = await fetch(`${EXT_SUPABASE_URL}/rest/v1/app_settings?on_conflict=key`, {
      method: "POST",
      headers: { ...headers(key), Prefer: "resolution=merge-duplicates,return=minimal" },
      body: JSON.stringify([{ key: CONTATO_KEY, value: JSON.stringify(data.config) }]),
    });
    if (!res.ok) throw new Error(`Não foi possível salvar. ${await readError(res)}`);
    return { ok: true as const };
  });

/** Formas de contato liberadas para quem está logado. */
export const getMyContato = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ accessToken: z.string().optional() }).parse(d))
  .handler(async ({ data }): Promise<ContatoOpcoes> => {
    const key = serviceKey();
    const me = await requireUser(key, data.accessToken);
    return contatoLiberado(me.type, await readContatoConfig(key));
  });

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
    const fields = writableEntrega(me, data.entrega);
    const url = data.id
      ? `${EXT_SUPABASE_URL}/rest/v1/entregas?id=eq.${data.id}`
      : `${EXT_SUPABASE_URL}/rest/v1/entregas`;
    const res = await fetch(url, {
      method: data.id ? "PATCH" : "POST",
      headers: { ...headers(key), Prefer: "return=representation" },
      body: JSON.stringify(data.id ? fields : { ...fields, created_by: me.id }),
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
      body: JSON.stringify(novas.map((e) => ({ ...writableEntrega(me, e), created_by: me.id, lote }))),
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
    if (!entrega) return { entrega: null, contato: null, opcoes: { whatsapp: false, sistema: false } };
    const opcoes = resolveContato(me.type, await readContatoConfig(key), entrega);
    const readContato = async (filter: string) => {
      const res = await fetch(
        `${EXT_SUPABASE_URL}/rest/v1/profiles?${filter}&active=not.is.false&select=id,name,whatsapp,type&limit=1`,
        { headers: headers(key) },
      );
      return res.ok ? ((await res.json()) as EntregaContato[])[0] : undefined;
    };
    // Quem cadastrou; se não houver registro, ou se a conta saiu ou foi bloqueada, o admin principal.
    const c =
      (entrega.created_by && (await readContato(`id=eq.${encodeURIComponent(entrega.created_by)}`))) ||
      (await readContato("type=eq.admin&order=user_number.asc"));
    const contato: EntregaContato | null = c
      ? { id: c.id, name: c.name ?? "", whatsapp: opcoes.whatsapp ? (c.whatsapp ?? "") : "", type: c.type }
      : null;
    return { entrega, contato, opcoes };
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

import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { EXT_SUPABASE_URL } from "@/integrations/supabase/external-config";

const signupProfileSchema = z.object({
  accessToken: z.string().min(1),
  profile: z.object({
    id: z.string().uuid(),
    // Cadastro público: só clientes. Equipe de apoio é criada por createStaffMember.
    type: z.enum(["empresa", "motorista"]),
    name: z.string().min(1),
    cnpj: z.string().nullable().optional(),
    cpf: z.string().nullable().optional(),
    whatsapp: z.string().nullable().optional(),
    foto_url: z.string().nullable().optional(),
    cidade: z.string().nullable().optional(),
    estado: z.string().nullable().optional(),
    placa: z.string().nullable().optional(),
    tipo_veiculo: z.string().nullable().optional(),
    rntrc: z.string().nullable().optional(),
    carroceria: z.string().nullable().optional(),
    peso: z.string().nullable().optional(),
    nome_fantasia: z.string().nullable().optional(),
    perfil_empresa: z.string().nullable().optional(),
    site_rede_social: z.string().nullable().optional(),
  }),
});

export type SignupProfileInsert = z.infer<typeof signupProfileSchema>["profile"];

type ProfileInsertError = {
  code?: string;
  message?: string;
  details?: string;
  hint?: string;
};

/** Grava o perfil reservando o próximo código livre (EMP-0001, MOT-0007, ...). */
async function insertProfile(
  serviceKey: string,
  profile: Record<string, unknown>,
  prefix: "EMP" | "MOT" | "COL",
): Promise<ProfileInsertError | null> {
  const serviceHeaders = {
    apikey: serviceKey,
    Authorization: `Bearer ${serviceKey}`,
    "Content-Type": "application/json",
  };

  const listResponse = await fetch(
    `${EXT_SUPABASE_URL}/rest/v1/profiles?select=user_number&user_number=like.${encodeURIComponent(`${prefix}-%`)}&order=user_number.desc&limit=1`,
    { headers: serviceHeaders },
  );
  if (!listResponse.ok) {
    const error = (await listResponse.json().catch(() => ({}))) as ProfileInsertError;
    return { ...error, code: error.code ?? `HTTP_${listResponse.status}` };
  }

  const rows = (await listResponse.json()) as Array<{ user_number?: string }>;
  const current = Number.parseInt(rows[0]?.user_number?.split("-")[1] ?? "0", 10);
  let sequence = (Number.isFinite(current) ? current : 0) + 1;

  for (let attempt = 0; attempt < 20; attempt += 1) {
    const user_number = `${prefix}-${String(sequence).padStart(4, "0")}`;
    const insertResponse = await fetch(`${EXT_SUPABASE_URL}/rest/v1/profiles`, {
      method: "POST",
      headers: { ...serviceHeaders, Prefer: "return=minimal" },
      body: JSON.stringify({ ...profile, user_number }),
    });
    if (insertResponse.ok) return null;

    const error = (await insertResponse.json().catch(() => ({}))) as ProfileInsertError;
    const duplicateNumber =
      error.code === "23505" &&
      `${error.message ?? ""} ${error.details ?? ""}`.toLowerCase().includes("user_number");
    if (!duplicateNumber) return { ...error, code: error.code ?? `HTTP_${insertResponse.status}` };
    sequence += 1;
  }

  return {
    code: "23505",
    message: "Não foi possível reservar um código de usuário após 20 tentativas.",
  };
}

/**
 * Creates the profile on the server after verifying that the supplied session
 * belongs to the new account. The service key can see every existing number,
 * unlike the newly-created browser session restricted by RLS.
 */
export const createSignupProfile = createServerFn({ method: "POST" })
  .inputValidator(signupProfileSchema)
  .handler(async ({ data }): Promise<{ error: ProfileInsertError | null }> => {
    const serviceKey = process.env.EXT_SUPABASE_SERVICE_ROLE_KEY;
    if (!serviceKey) {
      return {
        error: {
          code: "SERVER_CONFIG",
          message: "A chave EXT_SUPABASE_SERVICE_ROLE_KEY não está configurada no servidor.",
        },
      };
    }

    const userResponse = await fetch(`${EXT_SUPABASE_URL}/auth/v1/user`, {
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${data.accessToken}`,
      },
    });
    if (!userResponse.ok) {
      return { error: { code: "INVALID_SESSION", message: "Sessão do novo usuário inválida." } };
    }
    const authUser = (await userResponse.json()) as { id?: string };
    if (authUser.id !== data.profile.id) {
      return { error: { code: "USER_MISMATCH", message: "A sessão não pertence ao novo usuário." } };
    }

    const error = await insertProfile(
      serviceKey,
      data.profile,
      data.profile.type === "empresa" ? "EMP" : "MOT",
    );
    return { error };
  });

/** Cria um login da equipe de apoio. Só o administrador pode chamar. */
export const createStaffMember = createServerFn({ method: "POST" })
  .inputValidator(
    z.object({
      name: z.string().trim().min(1).max(200),
      email: z.string().trim().toLowerCase().email("Email inválido."),
      password: z.string().min(6, "A senha deve ter pelo menos 6 caracteres."),
      cpf: z.string().nullable(),
      cnpj: z.string().nullable(),
    }),
  )
  .handler(async ({ data }): Promise<{ error: ProfileInsertError | null }> => {
    const { requireActiveCaller, requireServiceKey, serviceHeaders } = await import("./caller.server");
    const key = requireServiceKey();
    const caller = await requireActiveCaller(key);
    if (caller.type !== "admin") {
      throw new Error("Apenas administradores podem criar membros da equipe de apoio.");
    }
    const headers = { ...serviceHeaders(key), "Content-Type": "application/json" };
    const res = await fetch(`${EXT_SUPABASE_URL}/auth/v1/admin/users`, {
      method: "POST",
      headers,
      body: JSON.stringify({ email: data.email, password: data.password, email_confirm: true }),
    });
    const created = (await res.json().catch(() => ({}))) as {
      id?: string;
      msg?: string;
      message?: string;
      error_code?: string;
    };
    if (!res.ok || !created.id) {
      return {
        error: {
          code: created.error_code ?? `HTTP_${res.status}`,
          message: created.msg ?? created.message ?? "Não foi possível criar o login.",
        },
      };
    }
    const error = await insertProfile(
      key,
      {
        id: created.id,
        type: "colaborador",
        name: data.name,
        cpf: data.cpf,
        cnpj: data.cnpj,
        active: true,
      },
      "COL",
    );
    if (error) {
      // Desfaz o login para o email não ficar preso sem perfil.
      await fetch(`${EXT_SUPABASE_URL}/auth/v1/admin/users/${created.id}`, {
        method: "DELETE",
        headers,
      }).catch(() => undefined);
    }
    return { error };
  });

import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { EXT_SUPABASE_URL } from "@/integrations/supabase/external-config";
import { canManageAccount } from "@/lib/auth/permissions";

/**
 * Exclui uma conta (login e perfil). Permitido para a própria pessoa (inclusive ao
 * desfazer um cadastro que falhou), para o admin e, só com clientes, para a equipe de apoio.
 */
export const deleteAuthUser = createServerFn({ method: "POST" })
  .inputValidator((data) => z.object({ userId: z.string().uuid() }).parse(data))
  .handler(async ({ data }) => {
    const {
      readAccount,
      requireActiveCaller,
      requireAuthUserId,
      requireServiceKey,
      serviceHeaders,
    } = await import("./caller.server");
    const key = requireServiceKey();
    const callerId = await requireAuthUserId(key);

    // Quem apaga a si mesmo pode ainda não ter perfil (cadastro que falhou no meio).
    if (callerId !== data.userId) {
      const caller = await requireActiveCaller(key);
      const target = await readAccount(key, data.userId);
      // Conta sem perfil não tem tipo conhecido: só o admin pode apagar.
      if (!canManageAccount(caller, target ?? { id: data.userId, type: "" })) {
        throw new Error("Você não tem permissão para excluir esta conta.");
      }
    }

    await fetch(`${EXT_SUPABASE_URL}/rest/v1/profiles?id=eq.${encodeURIComponent(data.userId)}`, {
      method: "DELETE",
      headers: serviceHeaders(key),
    }).catch(() => undefined);

    const delRes = await fetch(
      `${EXT_SUPABASE_URL}/auth/v1/admin/users/${encodeURIComponent(data.userId)}`,
      { method: "DELETE", headers: serviceHeaders(key) },
    );
    if (!delRes.ok && delRes.status !== 404) {
      const text = await delRes.text().catch(() => "");
      throw new Error(`Não foi possível excluir a conta. ${text}`.trim());
    }
    return { ok: true as const };
  });

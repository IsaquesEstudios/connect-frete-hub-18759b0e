import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { EXT_SUPABASE_URL } from "@/integrations/supabase/external-config";
import { allowedProfilePatch } from "@/lib/auth/permissions";

export const adminUpdateProfile = createServerFn({ method: "POST" })
  .inputValidator((data) =>
    z
      .object({
        userId: z.string().uuid(),
        patch: z.record(z.string(), z.union([z.string(), z.boolean(), z.null()])),
      })
      .parse(data),
  )
  .handler(async ({ data }) => {
    const { readAccount, requireActiveCaller, requireServiceKey, serviceHeaders } =
      await import("./caller.server");
    const key = requireServiceKey();
    const caller = await requireActiveCaller(key);
    const target = caller.id === data.userId ? caller : await readAccount(key, data.userId);
    if (!target) throw new Error("Perfil não encontrado.");
    const patch = allowedProfilePatch(caller, target, data.patch);

    const updateRes = await fetch(
      `${EXT_SUPABASE_URL}/rest/v1/profiles?id=eq.${encodeURIComponent(data.userId)}`,
      {
        method: "PATCH",
        headers: {
          ...serviceHeaders(key),
          "Content-Type": "application/json",
          Prefer: "return=representation",
        },
        body: JSON.stringify(patch),
      },
    );
    if (!updateRes.ok) {
      const text = await updateRes.text().catch(() => "");
      throw new Error(`Não foi possível salvar o perfil. ${text}`.trim());
    }
    const rows = (await updateRes.json()) as Array<
      Record<string, string | number | boolean | null>
    >;
    if (!rows[0]) throw new Error("Perfil não encontrado.");
    return { ok: true as const, row: rows[0] };
  });

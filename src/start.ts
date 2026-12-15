import { createStart, createMiddleware } from "@tanstack/react-start";

import { installRetryFetch } from "@/lib/net/retry-fetch";
import { EXT_SUPABASE_URL } from "@/integrations/supabase/external-config";
import { renderErrorPage } from "./lib/error-page";
import { attachExternalSupabaseAuth } from "@/lib/auth/attach-external-auth";
import { attachSupabaseAuth } from "@/integrations/supabase/auth-attacher";

installRetryFetch(EXT_SUPABASE_URL);

const errorMiddleware = createMiddleware().server(async ({ next }) => {
  try {
    return await next();
  } catch (error) {
    if (error != null && typeof error === "object" && "statusCode" in error) {
      throw error;
    }
    console.error(error);
    return new Response(renderErrorPage(), {
      status: 500,
      headers: { "content-type": "text/html; charset=utf-8" },
    });
  }
});

export const startInstance = createStart(() => ({
  functionMiddleware: [attachSupabaseAuth, attachExternalSupabaseAuth],
  requestMiddleware: [errorMiddleware],
}));

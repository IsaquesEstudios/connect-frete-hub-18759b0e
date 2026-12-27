import type { ErrorRouteComponent } from "@tanstack/react-router";
import { Outlet, createFileRoute, useNavigate, useLocation, useRouter, Link } from "@tanstack/react-router";
import { useEffect } from "react";
import { toast } from "sonner";
import { AppSidebar } from "@/components/layout/AppSidebar";
import { AppTopBar } from "@/components/layout/AppTopBar";
import { SyncProgressBar } from "@/components/chat/SyncProgressBar";
import { SidebarProvider } from "@/components/ui/sidebar";
import { FullscreenLoading } from "@/components/ui/loading";
import { useAuth } from "@/lib/auth/useAuth";
import { refreshCurrentUser, forceLogoutBlocked } from "@/lib/auth/session";
import { repo } from "@/lib/data";
import { phoneDigits } from "@/lib/format-phone";
import { useRepoVersion } from "@/lib/hooks/useRepo";

function AppErrorComponent({ error, reset }: { error: Error; reset: () => void }) {
  const router = useRouter();
  useEffect(() => {
    console.error("[_app] boundary caught:", error);
  }, [error]);
  return (
    <div className="flex min-h-screen flex-1 items-center justify-center p-6">
      <div className="max-w-md text-center">
        <h2 className="text-lg font-semibold">Não foi possível carregar esta página</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          {error?.message || "Ocorreu um erro inesperado."}
        </p>
        <div className="mt-4 flex justify-center gap-2">
          <button
            onClick={() => { router.invalidate(); reset(); }}
            className="inline-flex items-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90"
          >
            Tentar novamente
          </button>
          <Link
            to="/"
            className="inline-flex items-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium hover:bg-accent"
          >
            Início
          </Link>
        </div>
      </div>
    </div>
  );
}

function AppNotFoundComponent() {
  return (
    <div className="flex min-h-screen flex-1 items-center justify-center p-6">
      <div className="max-w-md text-center">
        <h2 className="text-lg font-semibold">Página não encontrada</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          A rota acessada não existe dentro do painel.
        </p>
        <div className="mt-4">
          <Link
            to="/"
            className="inline-flex items-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90"
          >
            Voltar ao início
          </Link>
        </div>
      </div>
    </div>
  );
}

export const Route = createFileRoute("/_app")({
  ssr: false,
  component: AppGate,
  errorComponent: AppErrorComponent as unknown as ErrorRouteComponent,
  notFoundComponent: AppNotFoundComponent,
});

function AppGate() {
  const { user, loading } = useAuth();
  const repoVersion = useRepoVersion();
  const navigate = useNavigate();
  const location = useLocation();

  useEffect(() => {
    if (!loading && !user) navigate({ to: "/auth" });
  }, [loading, user, navigate]);

  const kickBlocked = () => {
    toast.error("Sua conta foi bloqueada. Entre em contato com o administrador.");
    void forceLogoutBlocked().finally(() => navigate({ to: "/auth" }));
  };

  // Bloqueio em tempo real: o realtime de profiles atualiza o repo, então
  // assim que o admin bloquear, a sessão cai sem precisar recarregar.
  useEffect(() => {
    if (!user) return;
    if (repo.getUser(user.id)?.active === false) kickBlocked();
  }, [user?.id, repoVersion]);

  // Revalida ao navegar, ao voltar para a aba e a cada 1 minuto.
  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    const check = () => {
      refreshCurrentUser()
        .then((freshUser) => {
          if (cancelled || freshUser) return;
          kickBlocked();
        })
        .catch(() => undefined);
    };
    check();
    const id = window.setInterval(() => {
      if (document.visibilityState === "visible") check();
    }, 60_000);
    const onVisible = () => {
      if (document.visibilityState === "visible") check();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [user?.id, location.pathname, navigate]);


  // Força usuários antigos a preencher WhatsApp (obrigatório)
  useEffect(() => {
    if (!user) return;
    const missingWhats = !user.whatsapp || phoneDigits(user.whatsapp).length < 10;
    if (missingWhats && location.pathname !== "/perfil") {
      toast.warning("Complete seu cadastro: informe seu número de WhatsApp para continuar.");
      navigate({ to: "/perfil" });
    }
  }, [user, location.pathname, navigate]);

  // Presence: keep this user marked online while mounted
  useEffect(() => {
    if (!user) return;
    const id = user.id;
    repo.setPresence(id, true);
    return () => repo.setPresence(id, false);
  }, [user?.id]);

  void repoVersion;
  if (loading) {
    return <FullscreenLoading label="Carregando..." />;
  }
  if (!user) return null;

  return (
    <SidebarProvider defaultOpen={false}>
      <div className="h-screen max-h-screen flex w-full overflow-hidden">
        <AppSidebar user={user} />
        <div className="flex-1 min-w-0 min-h-0 flex flex-col relative">
          <AppTopBar user={user} />
          <SyncProgressBar />
          <div className="flex-1 min-h-0 overflow-y-auto">
            <Outlet />
          </div>
        </div>
      </div>
    </SidebarProvider>
  );
}


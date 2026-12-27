import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { ArrowLeft, Ban, MessageCircle, MessagesSquare, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/loose-client";
import { useAuth } from "@/lib/auth/useAuth";
import { getEntrega, setEntregaActive, type Entrega, type EntregaContato } from "@/lib/data/entregas.functions";
import type { ContatoOpcoes } from "@/lib/entregas-contato";
import { canEditEntrega } from "@/lib/entregas-status";

export const Route = createFileRoute("/_app/entregas_/$id")({
  head: () => ({ meta: [
    { title: "Detalhes da entrega — SV Logística" },
    { name: "description", content: "Informações da entrega e contato com o responsável na SV Logística." },
    { property: "og:title", content: "Detalhes da entrega — SV Logística" },
    { property: "og:description", content: "Informações da entrega e contato com o responsável na SV Logística." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
  ] }),
  component: EntregaDetalhe,
});

function waLink(phone: string, text: string) {
  let d = phone.replace(/\D/g, "");
  if (d.length >= 10 && !d.startsWith("55")) d = "55" + d;
  return `https://wa.me/${d}?text=${encodeURIComponent(text)}`;
}

function EntregaDetalhe() {
  const { id } = Route.useParams();
  const { user } = useAuth();
  const [state, setState] = useState<{ entrega: Entrega | null; contato: EntregaContato | null; opcoes: ContatoOpcoes } | null>(null);
  const [error, setError] = useState("");
  const [updating, setUpdating] = useState(false);

  const toggleActive = async () => {
    const entrega = state?.entrega;
    if (!entrega || updating) return;
    if (entrega.active && !confirm(`Desativar a entrega ${entrega.codigo}?`)) return;
    setUpdating(true);
    try {
      const { data } = await supabase.auth.getSession();
      const updated = await setEntregaActive({ data: { id, active: !entrega.active, accessToken: data.session?.access_token } });
      setState((prev) => prev ? { ...prev, entrega: updated } : prev);
      toast.success(updated.active ? "Entrega ativada." : "Entrega desativada.");
    } catch (e) {
      toast.error((e as Error).message || "Não foi possível alterar a situação.");
    } finally {
      setUpdating(false);
    }
  };

  useEffect(() => {
    void (async () => {
      try {
        const { data } = await supabase.auth.getSession();
        setState(await getEntrega({ data: { id, accessToken: data.session?.access_token } }));
      } catch (e) {
        setError((e as Error).message || "Não foi possível carregar a entrega.");
      }
    })();
  }, [id]);

  const back = (
    <Link to="/entregas" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
      <ArrowLeft className="h-4 w-4" /> Voltar para entregas
    </Link>
  );

  if (error) return <div className="space-y-4 p-6">{back}<p className="text-destructive">{error}</p></div>;
  if (!state) return <div className="p-6 text-muted-foreground">Carregando…</div>;
  const { entrega: e, contato, opcoes } = state;
  if (!e) return <div className="space-y-4 p-6">{back}<p>Esta entrega não existe mais ou já expirou.</p></div>;

  const rows: [string, string][] = [
    ["Código", e.codigo],
    ["Origem", `${e.cidade_origem}/${e.estado_origem}`],
    ["Destino", `${e.cidade_destino}/${e.estado_destino}`],
    ["Valor", e.valor],
    ["Forma de pagamento", e.forma_pagamento],
    ["Tipo de veículo", e.veiculo],
    ["Tipo de carroceria", e.carroceria],
    ["Peso suportado", e.peso],
    ["Material", e.material],
    ["Cadastrada em", new Date(e.created_at).toLocaleString("pt-BR")],
  ];
  const link = typeof window !== "undefined" ? `${window.location.origin}/entregas/${e.id}` : `/entregas/${e.id}`;
  const msg = `Olá! Tenho interesse na entrega ${e.codigo}: ${e.cidade_origem}/${e.estado_origem} → ${e.cidade_destino}/${e.estado_destino}.\n${link}`;
  const saveDraft = () => {
    if (contato) sessionStorage.setItem(`chat-draft:${contato.id}`, msg);
  };
  const chatTo = user?.type === "motorista" ? "/motorista" : user?.type === "empresa" ? "/empresa" : null;
  const isSelf = contato?.id === user?.id;
  const showWa = opcoes.whatsapp && !!contato?.whatsapp;
  const showChat = opcoes.sistema && !isSelf;
  const semWhats = opcoes.whatsapp && !opcoes.sistema && !contato?.whatsapp;
  const yellow = "bg-delivery-system text-delivery-warning-foreground hover:bg-delivery-system/90";

  return (
    <div className="mx-auto max-w-2xl space-y-5 p-4 md:p-6">
      {back}
      {canEditEntrega(user, e) && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="font-medium">Situação: {e.active ? "Ativa" : "Inativa"}</p>
          <Button className={e.active ? "bg-delivery-deactivate text-delivery-action-foreground hover:bg-delivery-deactivate/90" : "bg-delivery-reactivate text-delivery-action-foreground hover:bg-delivery-reactivate/90"} disabled={updating} onClick={() => void toggleActive()}>
            {e.active ? <Ban className="mr-2 h-4 w-4" /> : <RefreshCw className="mr-2 h-4 w-4" />} {updating ? "Salvando…" : e.active ? "Desativar frete" : "Reativar frete"}
          </Button>
        </div>
      )}
      <div className="rounded-xl border border-border bg-card p-5">
        <h1 className="break-words text-xl font-bold">
          {e.cidade_origem}/{e.estado_origem} → {e.cidade_destino}/{e.estado_destino}
        </h1>
        <dl className="mt-4 grid gap-3 sm:grid-cols-2">
          {rows.map(([k, v]) => (
            <div key={k} className="min-w-0">
              <dt className="text-xs text-muted-foreground">{k}</dt>
              <dd className="break-words font-medium">{v || "Não informado"}</dd>
            </div>
          ))}
        </dl>
      </div>

      {contato && (showWa || showChat || semWhats) && (
        <div className="space-y-3 rounded-xl border border-border bg-card p-5">
          <p className="text-sm text-muted-foreground">
            Responsável: <span className="font-medium text-foreground">{contato.name || "Equipe SV Logística"}</span>
          </p>
          {semWhats && (
            <p className="text-sm text-muted-foreground">
              O responsável ainda não cadastrou um número de WhatsApp.
            </p>
          )}
          <div className="flex flex-col gap-2 sm:flex-row">
            {showWa && (
              <Button asChild className="bg-green-600 text-white hover:bg-green-700">
                <a href={waLink(contato.whatsapp, msg)} target="_blank" rel="noreferrer">
                  <MessageCircle className="mr-2 h-4 w-4" /> Falar no WhatsApp
                </a>
              </Button>
            )}
            {showChat && chatTo && (
              <Button asChild className={yellow}>
                <Link to={chatTo} search={{ c: contato.id }} onClick={saveDraft}>
                  <MessagesSquare className="mr-2 h-4 w-4" /> Falar pelo sistema
                </Link>
              </Button>
            )}
            {showChat && !chatTo && (user?.type === "admin" || user?.type === "colaborador") && (
              <Button asChild className={yellow}>
                <Link
                  to={user.type === "admin" ? "/admin" : "/colaborador"}
                  search={{ u: contato.id }}
                  onClick={saveDraft}
                >
                  <MessagesSquare className="mr-2 h-4 w-4" /> Falar pelo sistema
                </Link>
              </Button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/loose-client";
import { getContatoConfig, saveContatoConfig } from "@/lib/data/entregas.functions";
import {
  CONTATO_PUBLICOS,
  type ContatoConfig,
  type ContatoOpcoes,
  type ContatoPublico,
} from "@/lib/entregas-contato";

const PUBLICO_LABEL: Record<ContatoPublico, string> = {
  motorista: "Motoristas",
  empresa: "Empresas",
  colaborador: "Equipe de apoio",
};

const OPCOES: { value: string; label: string; opcoes: ContatoOpcoes }[] = [
  {
    value: "ambos",
    label: "WhatsApp e Falar pelo sistema",
    opcoes: { whatsapp: true, sistema: true },
  },
  { value: "whatsapp", label: "Só WhatsApp", opcoes: { whatsapp: true, sistema: false } },
  { value: "sistema", label: "Só Falar pelo sistema", opcoes: { whatsapp: false, sistema: true } },
  { value: "nenhum", label: "Não mostrar contato", opcoes: { whatsapp: false, sistema: false } },
];

async function token() {
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token;
}

/** Só o admin: define quais botões de contato cada tipo de conta vê nas entregas. */
export function ContatoConfigForm() {
  const [config, setConfig] = useState<ContatoConfig | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const c = await getContatoConfig({ data: { accessToken: await token() } });
        if (alive) setConfig(c);
      } catch (e) {
        if (alive) toast.error((e as Error).message);
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!config) return;
    setSaving(true);
    try {
      await saveContatoConfig({ data: { accessToken: await token(), config } });
      toast.success("Opções de contato das entregas atualizadas.");
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={save} className="rounded-lg border bg-card p-6 space-y-5">
      <div>
        <h2 className="text-base font-semibold">Contato nas entregas</h2>
        <p className="mt-1 text-xs text-muted-foreground">
          Escolha quais botões cada tipo de conta vê ao abrir uma entrega. Vale para todas as
          entregas, inclusive as já cadastradas.
        </p>
      </div>
      {CONTATO_PUBLICOS.map((publico) => {
        const atual = config?.[publico];
        const value = OPCOES.find(
          (o) => o.opcoes.whatsapp === atual?.whatsapp && o.opcoes.sistema === atual?.sistema,
        )?.value;
        return (
          <div key={publico} className="space-y-2">
            <Label htmlFor={`contato-${publico}`}>{PUBLICO_LABEL[publico]}</Label>
            <select
              id={`contato-${publico}`}
              className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm"
              value={value ?? "ambos"}
              disabled={!config || saving}
              onChange={(e) => {
                const opcoes = OPCOES.find((o) => o.value === e.target.value)?.opcoes;
                if (opcoes) setConfig((c) => (c ? { ...c, [publico]: opcoes } : c));
              }}
            >
              {OPCOES.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </div>
        );
      })}
      <div className="flex justify-end">
        <Button type="submit" disabled={!config || saving}>
          {saving ? "Salvando…" : "Salvar opções de contato"}
        </Button>
      </div>
    </form>
  );
}

import { createFileRoute, Link } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Copy, FileDown, FileSpreadsheet, Pencil, Plus, RefreshCw, Trash2 } from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import { canManageEntregaStatus, matchesEntregaStatus, selectVisibleEntregas, type EntregaStatusFilter } from "@/lib/entregas-status";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/loose-client";
import { useAuth } from "@/lib/auth/useAuth";
import {
  deleteEntrega,
  listEntregas,
  saveEntrega,
  type Entrega,
} from "@/lib/data/entregas.functions";
import {
  EMPTY_ENTREGA,
  entregaText,
  gerarCodigo,
  parseEntregaText,
  type EntregaFields,
} from "@/lib/entregas-parse";
import {
  CARROCERIAS,
  TIPOS_VEICULO,
  citiesByUF,
  listUFs,
  loadMunicipios,
  type Municipio,
} from "@/lib/br-locations";

export const Route = createFileRoute("/_app/entregas")({
  head: () => ({
    meta: [
      { title: "Entregas — SV Logística" },
      { name: "description", content: "Entregas disponíveis cadastradas pela SV Logística." },
      { property: "og:title", content: "Entregas — SV Logística" },
      { property: "og:description", content: "Entregas disponíveis cadastradas pela SV Logística." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: EntregasPage,
});

const norm = (s: string) =>
  s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();

async function token() {
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token;
}

function fmt(iso: string) {
  return new Date(iso).toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

type Filters = {
  busca: string;
  estadoOrigem: string;
  cidadeOrigem: string;
  estadoDestino: string;
  cidadeDestino: string;
  codigo: string;
};
const EMPTY_FILTERS: Filters = {
  busca: "",
  estadoOrigem: "",
  cidadeOrigem: "",
  estadoDestino: "",
  cidadeDestino: "",
  codigo: "",
};

function EntregasPage() {
  const { user } = useAuth();
  const isAdmin = user?.type === "admin" || user?.type === "colaborador";
  const managesStatus = canManageEntregaStatus(user?.type);
  const [status, setStatus] = useState<EntregaStatusFilter>("todos");
  const [selected, setSelected] = useState<string[]>([]);
  const [rows, setRows] = useState<Entrega[]>([]);
  const [loading, setLoading] = useState(true);
  const [municipios, setMunicipios] = useState<Municipio[]>([]);
  const [filters, setFilters] = useState<Filters>(EMPTY_FILTERS);
  const [editing, setEditing] = useState<{ id?: string; fields: EntregaFields } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setRows(await listEntregas({ data: { accessToken: await token() } }));
    } catch (e) {
      toast.error((e as Error).message || "Não foi possível carregar as entregas.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    loadMunicipios().then(setMunicipios).catch(() => undefined);
  }, [load]);

  const ufs = useMemo(() => listUFs(municipios), [municipios]);

  const filtered = useMemo(() => {
    const f = filters;
    return rows.filter((r) => {
      if (managesStatus && !matchesEntregaStatus(r.active, status)) return false;
      if (f.estadoOrigem && norm(r.estado_origem) !== norm(f.estadoOrigem)) return false;
      if (f.estadoDestino && norm(r.estado_destino) !== norm(f.estadoDestino)) return false;
      if (f.cidadeOrigem && !norm(r.cidade_origem).includes(norm(f.cidadeOrigem))) return false;
      if (f.cidadeDestino && !norm(r.cidade_destino).includes(norm(f.cidadeDestino))) return false;
      if (f.codigo && !norm(r.codigo).includes(norm(f.codigo))) return false;
      if (f.busca) {
        const hay = norm(Object.values(r).join(" "));
        if (!hay.includes(norm(f.busca))) return false;
      }
      return true;
    });
  }, [rows, filters, managesStatus, status]);

  const copy = async (text: string, msg = "Dados copiados.") => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success(msg);
    } catch {
      toast.error("Não foi possível copiar.");
    }
  };

  const remove = async (r: Entrega) => {
    if (!confirm(`Excluir a entrega ${r.codigo}?`)) return;
    try {
      await deleteEntrega({ data: { accessToken: await token(), id: r.id } });
      setRows((prev) => prev.filter((x) => x.id !== r.id));
      toast.success("Entrega excluída.");
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  const header = ["Código", "Estado origem", "Cidade origem", "Estado destino", "Cidade destino", "Valor", "Forma de pagamento", "Veículo", "Carroceria", "Peso suportado", "Material", "Cadastro"];
  const toRow = (r: Entrega) => [r.codigo, r.estado_origem, r.cidade_origem, r.estado_destino, r.cidade_destino, r.valor ?? "", r.forma_pagamento ?? "", r.veiculo, r.carroceria, r.peso ?? "", r.material ?? "", fmt(r.created_at)];

  const exportCsv = () => {
    const esc = (v: string) => `"${v.replace(/"/g, '""')}"`;
    const csv = [header, ...filtered.map(toRow)].map((l) => l.map(esc).join(";")).join("\n");
    const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "entregas-svlogistica.csv";
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const exportPdf = async () => {
    const { default: jsPDF } = await import("jspdf");
    const { default: autoTable } = await import("jspdf-autotable");
    const doc = new jsPDF({ orientation: "landscape" });
    doc.text("Entregas — SV Logística", 14, 14);
    autoTable(doc, { head: [header], body: filtered.map(toRow), startY: 20, styles: { fontSize: 8 } });
    doc.save("entregas-svlogistica.pdf");
  };

  const set = (k: keyof Filters) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setFilters((f) => ({ ...f, [k]: e.target.value }));

  return (
    <div className="grid gap-6 p-4 md:p-6 lg:grid-cols-[260px_minmax(0,1fr)]">
      <datalist id="ent-ufs">
        {ufs.map((u) => (
          <option key={u.uf} value={u.uf}>{u.nome}</option>
        ))}
      </datalist>

      <aside className="space-y-3 rounded-xl border border-border bg-card p-4 lg:sticky lg:top-4 lg:self-start">
        <h2 className="font-semibold">Filtros</h2>
        <div className="space-y-1">
          <Label htmlFor="f-busca">Buscar</Label>
          <Input id="f-busca" placeholder="Qualquer dado da entrega" value={filters.busca} onChange={set("busca")} />
        </div>
        <div className="space-y-1">
          <Label htmlFor="f-eo">Estado de origem</Label>
          <Input id="f-eo" list="ent-ufs" value={filters.estadoOrigem} onChange={set("estadoOrigem")} />
        </div>
        <div className="space-y-1">
          <Label htmlFor="f-co">Cidade de origem</Label>
          <Input id="f-co" value={filters.cidadeOrigem} onChange={set("cidadeOrigem")} />
        </div>
        <div className="space-y-1">
          <Label htmlFor="f-ed">Estado de destino</Label>
          <Input id="f-ed" list="ent-ufs" value={filters.estadoDestino} onChange={set("estadoDestino")} />
        </div>
        <div className="space-y-1">
          <Label htmlFor="f-cd">Cidade de destino</Label>
          <Input id="f-cd" value={filters.cidadeDestino} onChange={set("cidadeDestino")} />
        </div>
        {isAdmin && (
          <div className="space-y-1">
            <Label htmlFor="f-cod">Código</Label>
            <Input id="f-cod" placeholder="Digite o código" value={filters.codigo} onChange={set("codigo")} />
          </div>
        )}
        <Button variant="outline" className="w-full" onClick={() => { setFilters(EMPTY_FILTERS); setStatus("todos"); }}>
          Limpar filtros
        </Button>
        {isAdmin && (
          <Button
            variant="outline"
            className="w-full"
            onClick={() => {
              const chosen = filtered.filter((r) => selected.includes(r.id));
              const target = chosen.length ? chosen : filtered;
              void copy(target.map(entregaText).join("\n\n"), `${target.length} entrega(s) copiada(s).`);
            }}
          >
            <Copy className="mr-2 h-4 w-4" /> {filtered.some((r) => selected.includes(r.id)) ? "Copiar selecionadas" : "Copiar filtradas"}
          </Button>
        )}
      </aside>

      <section className="min-w-0 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h1 className="text-2xl font-bold">Entregas</h1>
            <p className="text-sm text-muted-foreground">
              {filtered.length} entrega(s) · somem automaticamente após 2 dias
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" onClick={() => void load()}>
              <RefreshCw className="mr-2 h-4 w-4" /> Atualizar
            </Button>
            {isAdmin && (
              <>
                <Button variant="outline" size="sm" onClick={exportCsv}>
                  <FileSpreadsheet className="mr-2 h-4 w-4" /> CSV
                </Button>
                <Button variant="outline" size="sm" onClick={() => void exportPdf()}>
                  <FileDown className="mr-2 h-4 w-4" /> PDF
                </Button>
                <Button size="sm" onClick={() => setEditing({ fields: { ...EMPTY_ENTREGA, codigo: gerarCodigo() } })}>
                  <Plus className="mr-2 h-4 w-4" /> Cadastrar frete
                </Button>
              </>
            )}
          </div>
        </div>

        {managesStatus && (
          <div className="space-y-2">
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Situação e seleção das entregas">
              {([
                ["todos", "Todos", "bg-delivery-all hover:bg-delivery-all/90 text-delivery-action-foreground"],
                ["ativos", "Ativos", "bg-delivery-active hover:bg-delivery-active/90 text-delivery-action-foreground"],
                ["inativos", "Inativos", "bg-delivery-inactive hover:bg-delivery-inactive/90 text-delivery-warning-foreground"],
              ] as const).map(([value, label, color]) => (
                <Button key={value} size="sm" className={`h-8 min-w-20 rounded-sm px-4 ${color} ${status === value ? "ring-2 ring-ring ring-offset-2 ring-offset-background" : ""}`} aria-pressed={status === value} onClick={() => setStatus(value)}>{label}</Button>
              ))}
              <Button size="sm" className="h-8 rounded-sm bg-delivery-select px-4 text-delivery-action-foreground hover:bg-delivery-select/90" disabled={!filtered.length} onClick={() => setSelected((prev) => selectVisibleEntregas(prev, filtered.map((r) => r.id), true))}>
                Marcar Todos
              </Button>
              <Button size="sm" className="h-8 rounded-sm bg-delivery-clear px-4 text-delivery-action-foreground hover:bg-delivery-clear/90" disabled={!selected.length} onClick={() => setSelected((prev) => selectVisibleEntregas(prev, filtered.map((r) => r.id), false))}>
                Desmarcar Todos
              </Button>
            </div>
            <p className="text-sm text-muted-foreground">{filtered.filter((r) => selected.includes(r.id)).length} selecionada(s)</p>
          </div>
        )}

        {loading ? (
          <p className="text-muted-foreground">Carregando…</p>
        ) : filtered.length === 0 ? (
          <p className="rounded-xl border border-border p-8 text-center text-muted-foreground">
            Nenhuma entrega encontrada.
          </p>
        ) : (
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {filtered.map((r) => (
              <article key={r.id} className="relative space-y-2 rounded-xl border border-border bg-card p-4 transition-all duration-200 hover:-translate-y-1 hover:border-sky-500/60 hover:shadow-lg hover:shadow-sky-500/10 active:translate-y-0 active:scale-[0.98]">
                <Link to="/entregas/$id" params={{ id: r.id }} aria-label={`Ver entrega ${r.codigo}`} className="absolute inset-0 z-0 rounded-xl" />
                <div className="flex items-start justify-between gap-2">
                  {managesStatus && <Checkbox className="relative z-10 mt-1" aria-label={`Selecionar entrega ${r.codigo}`} checked={selected.includes(r.id)} onCheckedChange={(checked) => setSelected((prev) => selectVisibleEntregas(prev, [r.id], checked === true))} />}
                  <div className="min-w-0">
                    <p className="truncate font-semibold">
                      {r.cidade_origem}/{r.estado_origem} → {r.cidade_destino}/{r.estado_destino}
                    </p>
                    <p className="text-xs text-muted-foreground">Cód. {r.codigo} · {fmt(r.created_at)}</p>
                    {managesStatus && <p className="text-xs font-medium text-muted-foreground">{r.active ? "Ativa" : "Inativa"}</p>}
                  </div>
                </div>
                <p className="text-sm"><span className="text-muted-foreground">Veículo:</span> {r.veiculo}</p>
                <p className="text-sm"><span className="text-muted-foreground">Carroceria:</span> {r.carroceria}</p>
                {r.peso && <p className="text-sm"><span className="text-muted-foreground">Peso suportado:</span> {r.peso}</p>}
                {r.material && <p className="text-sm"><span className="text-muted-foreground">Material:</span> {r.material}</p>}
                {r.valor && <p className="text-sm"><span className="text-muted-foreground">Valor:</span> {r.valor}</p>}
                {r.forma_pagamento && <p className="text-sm"><span className="text-muted-foreground">Pagamento:</span> {r.forma_pagamento}</p>}
                {isAdmin && (
                  <div className="relative z-10 flex gap-1 pt-1">
                    <Button size="icon" variant="ghost" title="Copiar dados" onClick={() => copy(entregaText(r))}>
                      <Copy className="h-4 w-4" />
                    </Button>
                    <Button size="icon" variant="ghost" title="Editar" onClick={() => setEditing({ id: r.id, fields: { ...EMPTY_ENTREGA, ...Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v ?? ""])) } as EntregaFields })}>
                      <Pencil className="h-4 w-4" />
                    </Button>
                    <Button size="icon" variant="ghost" title="Excluir" onClick={() => void remove(r)}>
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                )}
              </article>
            ))}
          </div>
        )}
      </section>

      {editing && (
        <EntregaDialog
          initial={editing}
          municipios={municipios}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            void load();
          }}
        />
      )}
    </div>
  );
}

function EntregaDialog({
  initial,
  municipios,
  onClose,
  onSaved,
}: {
  initial: { id?: string; fields: EntregaFields };
  municipios: Municipio[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [f, setF] = useState<EntregaFields>(initial.fields);
  const [paste, setPaste] = useState("");
  const [saving, setSaving] = useState(false);
  const ufs = useMemo(() => listUFs(municipios), [municipios]);
  const ufCode = (v: string) => {
    const n = norm(v);
    return ufs.find((u) => norm(u.uf) === n || norm(u.nome) === n)?.uf ?? v.toUpperCase();
  };
  const citiesO = useMemo(() => citiesByUF(municipios, ufCode(f.estado_origem)), [municipios, f.estado_origem, ufs]);
  const citiesD = useMemo(() => citiesByUF(municipios, ufCode(f.estado_destino)), [municipios, f.estado_destino, ufs]);

  const up = (k: keyof EntregaFields) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setF((p) => ({ ...p, [k]: e.target.value }));

  const applyPaste = () => {
    const parsed = parseEntregaText(paste);
    const n = Object.keys(parsed).length;
    if (n === 0) {
      toast.error("Não encontrei nenhum campo no texto colado.");
      return;
    }
    setF((p) => ({ ...p, ...parsed }));
    toast.success(`${n} campo(s) preenchido(s).`);
  };

  const save = async () => {
    const fields = {
      ...f,
      codigo: f.codigo.trim() || gerarCodigo(),
      estado_origem: ufCode(f.estado_origem),
      estado_destino: ufCode(f.estado_destino),
    };
    setSaving(true);
    try {
      await saveEntrega({ data: { accessToken: await token(), ...(initial.id ? { id: initial.id } : {}), entrega: fields } });
      toast.success(initial.id ? "Entrega atualizada." : "Entrega cadastrada.");
      onSaved();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const field = (id: keyof EntregaFields, label: string, list?: string, placeholder = "Selecionar...") => (
    <div className="space-y-1">
      <Label htmlFor={`e-${id}`}>{label}</Label>
      <Input id={`e-${id}`} list={list} placeholder={placeholder} value={f[id]} onChange={up(id)} autoComplete="off" />
    </div>
  );

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{initial.id ? "Editar entrega" : "Cadastrar frete"}</DialogTitle>
        </DialogHeader>
        <datalist id="e-ufs">{ufs.map((u) => <option key={u.uf} value={u.uf}>{u.nome}</option>)}</datalist>
        <datalist id="e-cid-o">{citiesO.map((c) => <option key={c} value={c} />)}</datalist>
        <datalist id="e-cid-d">{citiesD.map((c) => <option key={c} value={c} />)}</datalist>
        <datalist id="e-veic">{TIPOS_VEICULO.flatMap((g) => g.opcoes).map((o) => <option key={o} value={o} />)}</datalist>
        <datalist id="e-carr">{CARROCERIAS.flatMap((g) => g.opcoes).map((o) => <option key={o} value={o} />)}</datalist>

        {!initial.id && (
          <div className="space-y-2 rounded-lg border border-dashed border-border p-3">
            <Label htmlFor="e-paste">Colar dados prontos (preenche sozinho)</Label>
            <Textarea
              id="e-paste"
              rows={5}
              value={paste}
              onChange={(e) => setPaste(e.target.value)}
              placeholder={"CÓDIGO CLIENTE - TT2244\nORIGEM - ARARIPINA-PE\nDESTINO - CURITIBA-PR\nVALOR - ...\n(as linhas podem vir em qualquer ordem)"}
            />
            <Button type="button" variant="secondary" size="sm" onClick={applyPaste}>
              Preencher campos
            </Button>
          </div>
        )}

        <div className="grid gap-3 sm:grid-cols-2">
          {field("estado_origem", "Estado de origem", "e-ufs")}
          {field("cidade_origem", "Cidade de origem", "e-cid-o")}
          {field("estado_destino", "Estado de destino", "e-ufs")}
          {field("cidade_destino", "Cidade de destino", "e-cid-d")}
          {field("veiculo", "Veículo", "e-veic")}
          {field("carroceria", "Carroceria", "e-carr")}
          {field("peso", "Peso suportado", undefined, "Ex.: 30 t")}
          {field("material", "Material", undefined, "Ex.: Gesso")}
          {field("valor", "Valor", undefined, "Ex.: 11,00 (a combinar)")}
          {field("forma_pagamento", "Forma de pagamento", undefined, "Ex.: PIX")}
          {field("codigo", "Código do cliente", undefined, "Gerado automaticamente")}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancelar</Button>
          <Button onClick={() => void save()} disabled={saving}>{saving ? "Salvando…" : "Salvar"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

import { createFileRoute, Link } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Ban, CheckSquare, Copy, FileDown, FileSpreadsheet, Link2, ListChecks, Pause, Pencil, Plus, RefreshCw, Square, Trash2 } from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import { canEditEntrega, canManageEntregaStatus, sortActiveFirst, matchesEntregaStatus, selectVisibleEntregas, type EntregaStatusFilter } from "@/lib/entregas-status";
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
  setEntregasActive,
  saveEntrega,
  saveEntregasBulk,
  type Entrega,
} from "@/lib/data/entregas.functions";
import {
  EMPTY_ENTREGA,
  entregaText,
  gerarCodigo,
  ENTREGA_CONTENT_FIELDS,
  parseEntregaText,
  parseEntregasBulk,
  type EntregaFields,
  type TextField,
} from "@/lib/entregas-parse";
import {
  CARROCERIAS,
  TIPOS_VEICULO,
  citiesByUF,
  listUFs,
  loadMunicipios,
  type Municipio,
} from "@/lib/br-locations";

type EntregasSearch = {
  q?: string; eo?: string; co?: string; ed?: string; cd?: string; veic?: string; carr?: string;
  cod?: string; status?: EntregaStatusFilter; de?: string; ate?: string; ordem?: Ordem; criador?: string;
};
type Ordem = "recentes" | "antigas" | "estado";
const SEARCH_KEYS = ["q", "eo", "co", "ed", "cd", "veic", "carr", "cod", "de", "ate", "criador"] as const;

export const Route = createFileRoute("/_app/entregas")({
  validateSearch: (search: Record<string, unknown>): EntregasSearch => {
    const out: EntregasSearch = {};
    for (const k of SEARCH_KEYS) {
      const v = search[k];
      if (typeof v === "string" && v) out[k] = v;
    }
    const st = search["status"];
    if (st === "todos" || st === "ativos" || st === "inativos") out.status = st;
    const o = search["ordem"];
    if (o === "recentes" || o === "antigas" || o === "estado") out.ordem = o;
    return out;
  },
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

/** Valores existentes com a quantidade de entregas: [["PE", 45], ...]. */
function countBy(rows: Entrega[], pick: (r: Entrega) => string): [string, number][] {
  const m = new Map<string, number>();
  for (const r of rows) {
    const v = (pick(r) ?? "").trim();
    if (v) m.set(v, (m.get(v) ?? 0) + 1);
  }
  return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0], "pt-BR"));
}

const selectCls = "h-9 w-full rounded-md border border-input bg-background px-2 text-sm";

function EntregasPage() {
  const { user } = useAuth();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const managesStatus = canManageEntregaStatus(user?.type);
  const isAdmin = managesStatus;
  const status: EntregaStatusFilter = search.status ?? "todos";
  const ordem: Ordem = search.ordem ?? "recentes";
  const [selected, setSelected] = useState<string[]>([]);
  const [rows, setRows] = useState<Entrega[]>([]);
  const [loading, setLoading] = useState(true);
  const [municipios, setMunicipios] = useState<Municipio[]>([]);
  const [editing, setEditing] = useState<{ id?: string; fields: EntregaFields } | null>(null);

  const setParam = (k: keyof EntregasSearch, v: string) =>
    void navigate({ to: ".", replace: true, search: (prev) => ({ ...prev, [k]: v || undefined }) });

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

  // As quantidades seguem a situação escolhida (Ativos/Inativos), para o número bater com a lista.
  const base = useMemo(() => rows.filter((r) => !managesStatus || matchesEntregaStatus(r.active, status)), [rows, managesStatus, status]);
  const ufsO = useMemo(() => countBy(base, (r) => r.estado_origem), [base]);
  const ufsD = useMemo(() => countBy(base, (r) => r.estado_destino), [base]);
  const cidO = useMemo(() => countBy(base.filter((r) => !search.eo || r.estado_origem === search.eo), (r) => r.cidade_origem), [base, search.eo]);
  const cidD = useMemo(() => countBy(base.filter((r) => !search.ed || r.estado_destino === search.ed), (r) => r.cidade_destino), [base, search.ed]);
  const veics = useMemo(() => countBy(base, (r) => r.veiculo), [base]);
  const carrs = useMemo(() => countBy(base, (r) => r.carroceria), [base]);

  const filtered = useMemo(() => {
    const f = search;
    const de = f.de ? new Date(`${f.de}T00:00:00`).getTime() : null;
    const ate = f.ate ? new Date(`${f.ate}T23:59:59`).getTime() : null;
    const list = rows.filter((r) => {
      if (managesStatus && !matchesEntregaStatus(r.active, status)) return false;
      if (f.eo && r.estado_origem !== f.eo) return false;
      if (f.ed && r.estado_destino !== f.ed) return false;
      if (f.co && r.cidade_origem !== f.co) return false;
      if (f.cd && r.cidade_destino !== f.cd) return false;
      if (f.veic && r.veiculo !== f.veic) return false;
      if (f.carr && r.carroceria !== f.carr) return false;
      if (f.criador && r.created_by !== f.criador) return false;
      const t = new Date(r.created_at).getTime();
      if (de !== null && t < de) return false;
      if (ate !== null && t > ate) return false;
      if (f.cod && !norm(r.codigo).includes(norm(f.cod))) return false;
      if (f.q && !norm(Object.values(r).join(" ")).includes(norm(f.q))) return false;
      return true;
    });
    list.sort((a, b) => {
      if (ordem === "estado") return `${a.estado_origem}${a.cidade_origem}`.localeCompare(`${b.estado_origem}${b.cidade_origem}`, "pt-BR");
      const d = new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
      return ordem === "antigas" ? -d : d;
    });
    return sortActiveFirst(list);
  }, [rows, search, managesStatus, status, ordem]);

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

  const chosen = filtered.filter((r) => selected.includes(r.id) && canEditEntrega(user, r));
  const [busy, setBusy] = useState(false);
  const bulkAction = async (kind: "delete" | "off" | "on") => {
    const targets = kind === "delete" ? chosen : chosen.filter((r) => r.active !== (kind === "on"));
    if (!targets.length) {
      toast.error("Marque ao menos uma entrega que você pode alterar.");
      return;
    }
    const label = kind === "delete" ? "Excluir" : kind === "off" ? "Desativar" : "Reativar";
    if (!confirm(`${label} ${targets.length} entrega(s)?`)) return;
    setBusy(true);
    let fail = 0;
    try {
      const t = await token();
      if (kind === "delete") {
        for (const r of targets) {
          try {
            await deleteEntrega({ data: { accessToken: t, id: r.id } });
          } catch {
            fail += 1;
          }
        }
      } else {
        const { updated } = await setEntregasActive({ data: { accessToken: t, ids: targets.map((r) => r.id), active: kind === "on" } });
        fail = targets.length - updated;
      }
    } catch (e) {
      setBusy(false);
      toast.error((e as Error).message || "Não foi possível alterar as entregas.");
      return;
    }
    setBusy(false);
    setSelected([]);
    if (fail) toast.error(`${targets.length - fail} de ${targets.length} entrega(s) alteradas.`);
    else toast.success(`${targets.length} entrega(s) ${kind === "delete" ? "excluída(s)" : kind === "off" ? "desativada(s)" : "reativada(s)"}.`);
    void load();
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

  const sel = (k: keyof EntregasSearch, label: string, opts: [string, number][]) => (
    <div className="space-y-1">
      <Label htmlFor={`f-${k}`}>{label}</Label>
      <select id={`f-${k}`} className={selectCls} value={search[k] ?? ""} onChange={(e) => setParam(k, e.target.value)}>
        <option value="">Selecionar..</option>
        {opts.map(([v, n]) => <option key={v} value={v}>{v} ({n})</option>)}
      </select>
    </div>
  );

  const copyLink = (extra?: Partial<EntregasSearch>) => {
    const url = new URL(window.location.href);
    if (extra) for (const [k, v] of Object.entries(extra)) if (v) url.searchParams.set(k, v);
    void copy(url.toString(), "Link copiado.");
  };

  return (
    <div className="grid grid-cols-1 gap-6 p-4 md:p-6 lg:grid-cols-[260px_minmax(0,1fr)]">
      <aside className="space-y-3 rounded-xl border border-border bg-card p-4 lg:sticky lg:top-4 lg:self-start">
        <h2 className="font-semibold">Filtros</h2>
        <div className="space-y-1">
          <Label htmlFor="f-busca">Buscar</Label>
          <Input id="f-busca" placeholder="Qualquer dado da entrega" value={search.q ?? ""} onChange={(e) => setParam("q", e.target.value)} />
        </div>
        {sel("eo", "Estado de origem", ufsO)}
        {sel("co", "Cidade de origem", cidO)}
        {sel("ed", "Estado de destino", ufsD)}
        {sel("cd", "Cidade de destino", cidD)}
        {sel("veic", "Tipo de veículo", veics)}
        {sel("carr", "Tipo de carroceria", carrs)}
        <div className="grid grid-cols-2 gap-2">
          <div className="space-y-1">
            <Label htmlFor="f-de">Lançada de</Label>
            <Input id="f-de" type="date" value={search.de ?? ""} onChange={(e) => setParam("de", e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="f-ate">Até</Label>
            <Input id="f-ate" type="date" value={search.ate ?? ""} onChange={(e) => setParam("ate", e.target.value)} />
          </div>
        </div>
        <div className="space-y-1">
          <Label htmlFor="f-ordem">Ordenar por</Label>
          <select id="f-ordem" className={selectCls} value={ordem} onChange={(e) => setParam("ordem", e.target.value === "recentes" ? "" : e.target.value)}>
            <option value="recentes">Lançamento (mais recentes)</option>
            <option value="antigas">Data (mais antigas)</option>
            <option value="estado">Estado de origem</option>
          </select>
        </div>
        {isAdmin && (
          <div className="space-y-1">
            <Label htmlFor="f-cod">Código</Label>
            <Input id="f-cod" placeholder="Digite o código" value={search.cod ?? ""} onChange={(e) => setParam("cod", e.target.value)} />
          </div>
        )}
        {isAdmin && user && (
          <label className="flex items-center gap-2 text-sm">
            <Checkbox checked={search.criador === user.id} onCheckedChange={(c) => setParam("criador", c === true ? user.id : "")} />
            Somente minhas entregas
          </label>
        )}
        <Button variant="outline" className="w-full" onClick={() => void navigate({ to: ".", replace: true, search: {} })}>
          Limpar filtros
        </Button>
        <Button variant="outline" className="w-full" onClick={() => copyLink()}>
          <Link2 className="mr-2 h-4 w-4" /> Copiar link dos filtros
        </Button>
        {isAdmin && user && (
          <Button variant="outline" className="w-full" onClick={() => {
            const url = new URL("/entregas", window.location.origin);
            url.searchParams.set("criador", user.id);
            void copy(url.toString(), "Link das suas entregas copiado.");
          }}>
            <Link2 className="mr-2 h-4 w-4" /> Link das minhas entregas
          </Button>
        )}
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
              {filtered.length} entrega(s) · ficam inativas após 2 dias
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
                ["todos", "Todos", ListChecks, "bg-delivery-all hover:bg-delivery-all/90 text-delivery-action-foreground"],
                ["ativos", "Ativos", CheckSquare, "bg-delivery-active hover:bg-delivery-active/90 text-delivery-action-foreground"],
                ["inativos", "Inativos", Pause, "bg-delivery-inactive hover:bg-delivery-inactive/90 text-delivery-warning-foreground"],
              ] as const).map(([value, label, Icon, color]) => (
                <Button key={value} size="sm" className={`h-8 rounded-sm px-3 font-semibold ${color} ${status === value ? "ring-2 ring-ring ring-offset-2 ring-offset-background" : ""}`} aria-pressed={status === value} onClick={() => setParam("status", value === "todos" ? "" : value)}><Icon className="mr-1.5 h-4 w-4" />{label}</Button>
              ))}
              <Button size="sm" className="h-8 rounded-sm bg-delivery-select px-3 font-semibold text-delivery-action-foreground hover:bg-delivery-select/90" disabled={!filtered.length} onClick={() => setSelected((prev) => selectVisibleEntregas(prev, filtered.map((r) => r.id), true))}>
                <CheckSquare className="mr-1.5 h-4 w-4" />Marcar Todos
              </Button>
              <Button size="sm" className="h-8 rounded-sm bg-delivery-clear px-3 font-semibold text-delivery-action-foreground hover:bg-delivery-clear/90" disabled={!selected.length} onClick={() => setSelected((prev) => selectVisibleEntregas(prev, filtered.map((r) => r.id), false))}>
                <Square className="mr-1.5 h-4 w-4" />Desmarcar Todos
              </Button>
              <Button size="sm" className="h-8 rounded-sm bg-delivery-delete px-3 font-semibold text-delivery-action-foreground hover:bg-delivery-delete/90" disabled={busy || !chosen.length} onClick={() => void bulkAction("delete")}>
                <Trash2 className="mr-1.5 h-4 w-4" />Deletar
              </Button>
              <Button size="sm" className="h-8 rounded-sm bg-delivery-deactivate px-3 font-semibold text-delivery-action-foreground hover:bg-delivery-deactivate/90" disabled={busy || !chosen.some((r) => r.active)} onClick={() => void bulkAction("off")}>
                <Ban className="mr-1.5 h-4 w-4" />Desativar Frete
              </Button>
              <Button size="sm" className="h-8 rounded-sm bg-delivery-reactivate px-3 font-semibold text-delivery-action-foreground hover:bg-delivery-reactivate/90" disabled={busy || !chosen.some((r) => !r.active)} onClick={() => void bulkAction("on")}>
                <RefreshCw className="mr-1.5 h-4 w-4" />Reativar Frete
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
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
            {filtered.map((r) => (
              <article key={r.id} className="relative min-w-0 space-y-2 rounded-xl border border-border bg-card p-4 transition-all duration-200 hover:-translate-y-1 hover:border-sky-500/60 hover:shadow-lg hover:shadow-sky-500/10 active:translate-y-0 active:scale-[0.98]">
                <Link to="/entregas/$id" params={{ id: r.id }} aria-label={`Ver entrega ${r.codigo}`} className="absolute inset-0 z-0 rounded-xl" />
                <div className="flex items-start gap-3">
                  {managesStatus && <Checkbox className="relative z-10 mt-1" aria-label={`Selecionar entrega ${r.codigo}`} checked={selected.includes(r.id)} onCheckedChange={(checked) => setSelected((prev) => selectVisibleEntregas(prev, [r.id], checked === true))} />}
                  <div className="min-w-0 flex-1">
                    <p className="break-words font-semibold">
                      {r.cidade_origem}/{r.estado_origem} → {r.cidade_destino}/{r.estado_destino}
                    </p>
                    <p className="text-xs text-muted-foreground">Cód. {r.codigo} · {fmt(r.created_at)}</p>
                    {managesStatus && <p className="text-xs font-medium text-muted-foreground">{r.active ? "Ativa" : "Inativa"}</p>}
                  </div>
                </div>
                <p className="text-sm"><span className="text-muted-foreground">Veículo:</span> {r.veiculo || "Não informado"}</p>
                <p className="text-sm"><span className="text-muted-foreground">Carroceria:</span> {r.carroceria || "Não informado"}</p>
                {r.peso && <p className="text-sm"><span className="text-muted-foreground">Peso suportado:</span> {r.peso}</p>}
                {r.material && <p className="text-sm"><span className="text-muted-foreground">Material:</span> {r.material}</p>}
                {r.valor && <p className="text-sm"><span className="text-muted-foreground">Valor:</span> {r.valor}</p>}
                {r.forma_pagamento && <p className="text-sm"><span className="text-muted-foreground">Pagamento:</span> {r.forma_pagamento}</p>}
                {canEditEntrega(user, r) && (
                  <div className="relative z-10 flex gap-1 pt-1">
                    <Button size="icon" variant="ghost" title="Copiar dados" onClick={() => copy(entregaText(r))}>
                      <Copy className="h-4 w-4" />
                    </Button>
                    <Button size="icon" variant="ghost" title="Editar" onClick={() => setEditing({ id: r.id, fields: { ...EMPTY_ENTREGA, ...Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v ?? ""])), contato_whatsapp: r.contato_whatsapp !== false, contato_sistema: r.contato_sistema !== false } as EntregaFields })}>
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
          podeEscolherContato={user?.type === "admin"}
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
  podeEscolherContato,
  initial,
  municipios,
  onClose,
  onSaved,
}: {
  podeEscolherContato: boolean;
  initial: { id?: string; fields: EntregaFields };
  municipios: Municipio[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [f, setF] = useState<EntregaFields>(initial.fields);
  const [paste, setPaste] = useState("");
  const [bulk, setBulk] = useState<Partial<EntregaFields>[]>([]);
  const [saving, setSaving] = useState(false);
  const ufs = useMemo(() => listUFs(municipios), [municipios]);
  const ufCode = (v: string) => {
    const n = norm(v);
    return ufs.find((u) => norm(u.uf) === n || norm(u.nome) === n)?.uf ?? v.toUpperCase();
  };
  const citiesO = useMemo(() => citiesByUF(municipios, ufCode(f.estado_origem)), [municipios, f.estado_origem, ufs]);
  const citiesD = useMemo(() => citiesByUF(municipios, ufCode(f.estado_destino)), [municipios, f.estado_destino, ufs]);

  const up = (k: TextField) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setF((p) => ({ ...p, [k]: e.target.value }));

  const applyPaste = () => {
    const blocks = parseEntregasBulk(paste);
    if (blocks.length > 1) {
      setBulk(blocks);
      toast.success(`${blocks.length} entregas encontradas no texto.`);
      return;
    }
    setBulk([]);
    const parsed = parseEntregaText(paste);
    const n = Object.keys(parsed).length;
    if (n === 0) {
      toast.error("Não encontrei nenhum campo no texto colado.");
      return;
    }
    setF((p) => ({ ...p, ...parsed }));
    toast.success(`${n} campo(s) preenchido(s).`);
  };

  const hasContent = (e: Partial<EntregaFields>) =>
    ENTREGA_CONTENT_FIELDS.some((k) => (e[k] ?? "").trim() !== "");

  const saveBulk = async () => {
    if (!f.contato_whatsapp && !f.contato_sistema) return toast.error("Escolha pelo menos uma forma de contato.");
    const entregas = bulk.filter(hasContent).map((b) => ({
      ...EMPTY_ENTREGA,
      ...b,
      codigo: (b.codigo ?? "").trim() || gerarCodigo(),
      estado_origem: ufCode(b.estado_origem ?? ""),
      estado_destino: ufCode(b.estado_destino ?? ""),
      contato_whatsapp: f.contato_whatsapp,
      contato_sistema: f.contato_sistema,
    }));
    if (!entregas.length) return toast.error("Nenhuma entrega com dados para cadastrar.");
    setSaving(true);
    try {
      const r = await saveEntregasBulk({ data: { accessToken: await token(), entregas } });
      toast.success(`${r.created} entrega(s) cadastrada(s).${r.skipped ? ` ${r.skipped} já existiam e foram ignoradas.` : ""}`);
      onSaved();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const save = async () => {
    if (bulk.length > 1) return saveBulk();
    if (!hasContent(f)) return toast.error("Preencha pelo menos um dado da entrega além do código.");
    if (!f.contato_whatsapp && !f.contato_sistema) return toast.error("Escolha pelo menos uma forma de contato.");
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

  const field = (id: TextField, label: string, list?: string, placeholder = "Selecionar...") => (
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
            {bulk.length > 1 && (
              <p className="text-sm font-medium">
                {bulk.length} entregas serão cadastradas de uma vez.{" "}
                <button type="button" className="underline" onClick={() => setBulk([])}>Cancelar</button>
              </p>
            )}
          </div>
        )}

        {podeEscolherContato && <div className="flex flex-wrap gap-4 rounded-lg border border-border p-3 text-sm">
          <span className="font-medium">Contato:</span>
          <label className="flex items-center gap-2">
            <Checkbox checked={f.contato_whatsapp} onCheckedChange={(c) => setF((p) => ({ ...p, contato_whatsapp: c === true }))} />
            WhatsApp
          </label>
          <label className="flex items-center gap-2">
            <Checkbox checked={f.contato_sistema} onCheckedChange={(c) => setF((p) => ({ ...p, contato_sistema: c === true }))} />
            Falar pelo sistema
          </label>
        </div>}

        {bulk.length <= 1 && <div className="grid gap-3 sm:grid-cols-2">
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
        </div>}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancelar</Button>
          <Button onClick={() => void save()} disabled={saving}>{saving ? "Salvando…" : bulk.length > 1 ? `Cadastrar ${bulk.length} entregas` : "Salvar"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

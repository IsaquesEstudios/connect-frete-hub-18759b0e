export type EntregaStatusFilter = "todos" | "ativos" | "inativos";

export function canManageEntregaStatus(type: string | undefined): boolean {
  return type === "admin";
}

export function entregaVisibilityQuery(type: string): string {
  return canManageEntregaStatus(type) ? "" : "&active=eq.true";
}

export function matchesEntregaStatus(active: boolean, filter: EntregaStatusFilter): boolean {
  return filter === "todos" || (filter === "ativos" ? active : !active);
}

export function selectVisibleEntregas(selected: string[], visible: string[], checked: boolean): string[] {
  const next = new Set(selected);
  for (const id of visible) {
    if (checked) next.add(id);
    else next.delete(id);
  }
  return [...next];
}
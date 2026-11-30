export type EntregaStatusFilter = "todos" | "ativos" | "inativos";

export const ENTREGA_LIFETIME_MS = 2 * 24 * 60 * 60 * 1000;

export function entregaExpirationCutoff(now: number = Date.now()): string {
  return new Date(now - ENTREGA_LIFETIME_MS).toISOString();
}

export function entregaHasExpired(createdAt: string, now: number = Date.now()): boolean {
  return new Date(createdAt).getTime() <= now - ENTREGA_LIFETIME_MS;
}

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
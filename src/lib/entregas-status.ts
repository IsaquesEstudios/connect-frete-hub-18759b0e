export type EntregaStatusFilter = "todos" | "ativos" | "inativos";

export const ENTREGA_LIFETIME_MS = 2 * 24 * 60 * 60 * 1000;

export function entregaExpirationCutoff(now: number = Date.now()): string {
  return new Date(now - ENTREGA_LIFETIME_MS).toISOString();
}

export function entregaHasExpired(createdAt: string, now: number = Date.now()): boolean {
  return new Date(createdAt).getTime() <= now - ENTREGA_LIFETIME_MS;
}

/**
 * Dados gravados ao ativar ou desativar. Reativar renova a data de lançamento,
 * senão uma entrega vencida voltaria a ficar inativa na próxima verificação de validade.
 */
export function entregaActivePatch(active: boolean, now: number = Date.now()): { active: boolean; created_at?: string } {
  return active ? { active: true, created_at: new Date(now).toISOString() } : { active: false };
}

/** Admin e equipe de apoio (tipo interno "colaborador") gerenciam entregas. */
export function canManageEntregaStatus(type: string | undefined): boolean {
  return type === "admin" || type === "colaborador";
}

/** Admin altera qualquer entrega; a equipe de apoio só as que ela mesma criou. */
export function canEditEntrega(
  user: { id: string; type: string } | null | undefined,
  entrega: { created_by?: string | null },
): boolean {
  if (!user) return false;
  if (user.type === "admin") return true;
  return user.type === "colaborador" && !!entrega.created_by && entrega.created_by === user.id;
}

/** Ativas sempre antes das inativas, mantendo a ordem escolhida dentro de cada grupo. */
export function sortActiveFirst<T extends { active: boolean }>(rows: T[]): T[] {
  return [...rows].sort((a, b) => Number(b.active) - Number(a.active));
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
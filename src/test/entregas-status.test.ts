import { describe, expect, it } from "vitest";
import { canEditEntrega, entregaActivePatch, sortActiveFirst, canManageEntregaStatus, entregaExpirationCutoff, entregaHasExpired, entregaVisibilityQuery, matchesEntregaStatus, selectVisibleEntregas } from "../lib/entregas-status";

describe("situação das entregas", () => {
  it("vence exatamente após dois dias, não antes", () => {
    const createdAt = "2026-11-28T17:19:00.000Z";
    expect(entregaHasExpired(createdAt, Date.parse("2026-11-30T17:18:59.999Z"))).toBe(false);
    expect(entregaHasExpired(createdAt, Date.parse("2026-11-30T17:19:00.000Z"))).toBe(true);
    expect(entregaExpirationCutoff(Date.parse("2026-11-30T17:19:00.000Z"))).toBe(createdAt);
  });
  it("entrega vencida reativada volta a valer por dois dias", () => {
    const now = Date.parse("2026-12-15T15:00:00.000Z");
    const patch = entregaActivePatch(true, now);
    expect(patch.active).toBe(true);
    expect(entregaHasExpired(patch.created_at ?? "2026-12-01T00:00:00.000Z", now)).toBe(false);
    expect(entregaHasExpired(patch.created_at ?? "", now + 2 * 24 * 60 * 60 * 1000)).toBe(true);
  });
  it("desativar não mexe na data de lançamento", () => {
    expect(entregaActivePatch(false)).toEqual({ active: false });
  });
  it("Todos inclui entregas ativas e inativas", () => {
    expect(matchesEntregaStatus(true, "todos")).toBe(true);
    expect(matchesEntregaStatus(false, "todos")).toBe(true);
  });
  it("Ativos inclui somente as ativas", () => {
    expect(matchesEntregaStatus(true, "ativos")).toBe(true);
    expect(matchesEntregaStatus(false, "ativos")).toBe(false);
  });
  it("Inativos inclui somente as inativas", () => {
    expect(matchesEntregaStatus(false, "inativos")).toBe(true);
    expect(matchesEntregaStatus(true, "inativos")).toBe(false);
  });
  it("Marcar todos seleciona as entregas filtradas sem duplicar", () => {
    expect(selectVisibleEntregas(["a"], ["a", "b"], true)).toEqual(["a", "b"]);
  });
  it("Desmarcar todos remove as entregas filtradas da seleção", () => {
    expect(selectVisibleEntregas(["a", "b", "c"], ["a", "b"], false)).toEqual(["c"]);
  });
  it("administrador e equipe de apoio podem alterar a situação", () => {
    expect(canManageEntregaStatus("admin")).toBe(true);
    expect(canManageEntregaStatus("colaborador")).toBe(true);
    for (const type of ["motorista", "empresa", undefined]) {
      expect(canManageEntregaStatus(type)).toBe(false);
    }
  });
  it("oculta inativas das consultas de usuários não administradores", () => {
    expect(entregaVisibilityQuery("admin")).toBe("");
    expect(entregaVisibilityQuery("motorista")).toBe("&active=eq.true");
    expect(entregaVisibilityQuery("empresa")).toBe("&active=eq.true");
    expect(entregaVisibilityQuery("colaborador")).toBe("");
  });
});
describe("permissão por criador", () => {
  it("admin edita qualquer entrega", () => {
    expect(canEditEntrega({ id: "a", type: "admin" }, { created_by: "x" })).toBe(true);
  });
  it("equipe de apoio edita só as próprias", () => {
    expect(canEditEntrega({ id: "c", type: "colaborador" }, { created_by: "c" })).toBe(true);
    expect(canEditEntrega({ id: "c", type: "colaborador" }, { created_by: "x" })).toBe(false);
    expect(canEditEntrega({ id: "c", type: "colaborador" }, { created_by: null })).toBe(false);
  });
  it("motorista não edita", () => {
    expect(canEditEntrega({ id: "m", type: "motorista" }, { created_by: "m" })).toBe(false);
  });
  it("ativas aparecem antes das inativas", () => {
    const r = sortActiveFirst([{ id: 1, active: false }, { id: 2, active: true }, { id: 3, active: false }, { id: 4, active: true }]);
    expect(r.map((x) => x.id)).toEqual([2, 4, 1, 3]);
  });
});

import { describe, expect, it } from "vitest";
import { allowedProfilePatch, canManageAccount } from "@/lib/auth/permissions";
import { resolveMediaType } from "@/lib/data/chat-media.functions";

const admin = { id: "a", type: "admin" };
const apoio = { id: "c", type: "colaborador" };
const empresa = { id: "e", type: "empresa" };
const motorista = { id: "m", type: "motorista" };

describe("permissões de conta", () => {
  it("ninguém se promove editando o próprio perfil", () => {
    for (const caller of [empresa, motorista, apoio]) {
      for (const type of ["admin", "colaborador"]) {
        if (type === caller.type) continue;
        expect(() => allowedProfilePatch(caller, caller, { type })).toThrow();
      }
    }
    expect(() => allowedProfilePatch(motorista, motorista, { type: "empresa" })).toThrow();
  });

  it("nem a equipe cria admin mudando o tipo de um cliente", () => {
    expect(() => allowedProfilePatch(admin, motorista, { type: "admin" })).toThrow();
    expect(() => allowedProfilePatch(apoio, motorista, { type: "colaborador" })).toThrow();
  });

  it("a equipe corrige um cliente entre empresa e motorista", () => {
    const patch = { name: "Ana", type: "empresa" };
    expect(allowedProfilePatch(apoio, motorista, patch)).toEqual(patch);
  });

  it("recusa colunas fora da lista", () => {
    for (const column of ["active", "user_number", "id", "email"]) {
      expect(() => allowedProfilePatch(empresa, empresa, { [column]: "x" })).toThrow();
    }
  });

  it("a equipe de apoio não mexe em admin nem em outro membro", () => {
    expect(canManageAccount(apoio, admin)).toBe(false);
    expect(canManageAccount(apoio, { id: "c2", type: "colaborador" })).toBe(false);
    expect(canManageAccount(apoio, { id: "x", type: "" })).toBe(false);
    expect(canManageAccount(apoio, empresa)).toBe(true);
    expect(canManageAccount(admin, apoio)).toBe(true);
    expect(canManageAccount(empresa, motorista)).toBe(false);
  });
});

describe("arquivos do chat", () => {
  it("aceita o que o chat usa e recusa conteúdo que roda no navegador", () => {
    expect(resolveMediaType("foto.jpg", "image/jpeg")).toEqual({ ext: "jpg", mime: "image/jpeg" });
    expect(resolveMediaType("audio.webm", "audio/webm;codecs=opus")?.ext).toBe("webm");
    expect(resolveMediaType("nota.pdf", "")?.mime).toBe("application/pdf");
    expect(resolveMediaType("x.csv", "text/html")?.mime).toBe("text/csv");
    expect(resolveMediaType("x.svg", "image/svg+xml")).toBeNull();
    expect(resolveMediaType("x.html", "text/html")).toBeNull();
    expect(resolveMediaType("x.exe", "application/octet-stream")).toBeNull();
  });
});

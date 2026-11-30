import { describe, expect, it } from "vitest";
import { EMPTY_ENTREGA, ENTREGA_CONTENT_FIELDS, sameEntregaContent, type EntregaFields } from "../lib/entregas-parse";

const entrega: EntregaFields = {
  ...EMPTY_ENTREGA, codigo: "TT2244", cidade_origem: "Araripina", estado_origem: "PE",
  cidade_destino: "Curitiba", estado_destino: "PR", veiculo: "Carreta",
  carroceria: "Graneleiro", valor: "11,00 (a combinar)", forma_pagamento: "PIX",
  peso: "30 t", material: "Gesso",
};

describe("duplicidade de entregas", () => {
  it("bloqueia todos os dados iguais mesmo com outro código automático", () => {
    expect(sameEntregaContent(entrega, { ...entrega, codigo: "TT9999" })).toBe(true);
  });
  it.each(ENTREGA_CONTENT_FIELDS)("permite cadastrar quando apenas %s é diferente", (field) => {
    expect(sameEntregaContent(entrega, { ...entrega, [field]: "Outro valor" })).toBe(false);
  });
  it("não usa espaços ou maiúsculas para contornar a repetição", () => {
    expect(sameEntregaContent(entrega, { ...entrega, cidade_origem: " ARARIPINA ", peso: "30   T" })).toBe(true);
  });
  it("compara também cadastros parciais sem inventar os campos ausentes", () => {
    const partial = { ...EMPTY_ENTREGA, codigo: "TT1000", material: "Gesso" };
    expect(sameEntregaContent(partial, { ...partial, codigo: "TT2000" })).toBe(true);
    expect(sameEntregaContent(partial, { ...partial, peso: "30 t" })).toBe(false);
  });
});
import { describe, expect, it } from "vitest";
import { EMPTY_ENTREGA, entregaSchema, parseEntregaText, parseEntregasBulk } from "../lib/entregas-parse";

describe("cadastro de entregas incompletas", () => {
  it("aceita somente os dados colados sem inventar os campos ausentes", () => {
    const parsed = parseEntregaText("MATERIAL - Gesso\nORIGEM - ARARIPINA-PE");
    expect(parsed).toEqual({ material: "Gesso", cidade_origem: "ARARIPINA", estado_origem: "PE" });
    expect(entregaSchema.parse({ codigo: "TT2244", ...parsed })).toEqual({
      ...EMPTY_ENTREGA,
      codigo: "TT2244",
      material: "Gesso",
      cidade_origem: "ARARIPINA",
      estado_origem: "PE",
    });
  });

  it.each([
    "estado_origem", "cidade_origem", "estado_destino", "cidade_destino",
    "veiculo", "carroceria", "valor", "forma_pagamento", "peso", "material",
  ] as const)("permite salvar sem preencher %s", (field) => {
    const fields = {
      ...EMPTY_ENTREGA, codigo: "TT2244", estado_origem: "PE", cidade_origem: "ARARIPINA",
      estado_destino: "PR", cidade_destino: "CURITIBA", veiculo: "Carreta",
      carroceria: "Graneleiro", valor: "11,00", forma_pagamento: "PIX", peso: "30 t", material: "Gesso",
    };
    const { [field]: omitted, ...partial } = fields;
    expect(omitted).not.toBe("");
    expect(entregaSchema.parse(partial)[field]).toBe("");
    expect(entregaSchema.parse({ ...fields, [field]: "" })[field]).toBe("");
  });
});

describe("parseEntregaText", () => {
  it("preenche todos os campos a partir do texto colado", () => {
    const r = parseEntregaText(
      "ESTADO DE ORIGEM: SP\nCIDADE DE ORIGEM: Campinas\nESTADO DE DESTINO: MT\nCIDADE DE DESTINO: Sinop\nVEÍCULO: Carreta\nCARROCERIA: Graneleiro\nCÓDIGO: TT106",
    );
    expect(r).toEqual({
      estado_origem: "SP",
      cidade_origem: "Campinas",
      estado_destino: "MT",
      cidade_destino: "Sinop",
      veiculo: "Carreta",
      carroceria: "Graneleiro",
      codigo: "TT106",
    });
  });
  it("ignora campos ainda com 'Selecionar...'", () => {
    expect(parseEntregaText("VEÍCULO: Selecionar...\nCÓDIGO: Digite o código.")).toEqual({});
  });
});

describe("parseEntregaText — formato com traço", () => {
  const texto = [
    "CODICO CLIENTE - TT2244",
    "ORIGEM - ARARIPINA-PE",
    "DESTINO - CURITIBA-PR",
    "VALOR - 11,00 (ACOMBINAR)",
    "FORMA DE PAGAMENTO - PIX",
    "TIPO DE VEICULO - Carreta",
    "TIPO DE CARROCERIA - Graneleiro",
    "PESO SUPORTADO - 30 t",
    "MATERIAL - Gesso",
  ];
  const esperado = {
    codigo: "TT2244",
    cidade_origem: "ARARIPINA",
    estado_origem: "PE",
    cidade_destino: "CURITIBA",
    estado_destino: "PR",
    valor: "11,00 (ACOMBINAR)",
    forma_pagamento: "PIX",
    veiculo: "Carreta",
    carroceria: "Graneleiro",
    peso: "30 t",
    material: "Gesso",
  };
  it("preenche todos os campos", () => {
    expect(parseEntregaText(texto.join("\n"))).toEqual(esperado);
  });
  it("funciona com as linhas em outra ordem", () => {
    expect(parseEntregaText([...texto].reverse().join("\n"))).toEqual(esperado);
  });
});

describe("cadastro em massa e entrega vazia", () => {
  it("separa blocos por linha em branco", () => {
    const t = "ORIGEM - ARARIPINA-PE\nDESTINO - CURITIBA-PR\n\nORIGEM - IPUBI-PE\nDESTINO - CUIABA-MT";
    const r = parseEntregasBulk(t);
    expect(r).toHaveLength(2);
    expect(r[1]?.cidade_origem).toBe("IPUBI");
  });
  it("blocos repetidos viram entregas separadas", () => {
    const b = "ORIGEM - ARARIPINA-PE\nDESTINO - CURITIBA-PR";
    expect(parseEntregasBulk(`${b}\n${b}\n${b}`)).toHaveLength(3);
  });
  it("não aceita entrega vazia", () => {
    expect(() => entregaSchema.parse({ codigo: "TT1000" })).toThrow();
  });
  it("exige ao menos uma forma de contato", () => {
    expect(() => entregaSchema.parse({ codigo: "TT1", material: "Gesso", contato_whatsapp: false, contato_sistema: false })).toThrow();
    expect(entregaSchema.parse({ codigo: "TT1", material: "Gesso", contato_whatsapp: false }).contato_sistema).toBe(true);
  });
});

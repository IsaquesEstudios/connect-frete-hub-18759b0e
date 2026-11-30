import { describe, expect, it } from "vitest";
import { parseEntregaText } from "@/lib/entregas-parse";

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

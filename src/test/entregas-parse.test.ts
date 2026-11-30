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

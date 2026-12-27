import { describe, expect, it } from "vitest";
import { parseContatoConfig, resolveContato } from "@/lib/entregas-contato";

const ambos = { whatsapp: true, sistema: true };
const soWhats = { whatsapp: true, sistema: false };
const soSistema = { whatsapp: false, sistema: true };
const nenhum = { whatsapp: false, sistema: false };

describe("opções de contato das entregas", () => {
  it("sem configuração, ou com valor inválido, mostra as duas para todos", () => {
    for (const v of [null, "", "{", "null", "[]", '{"motorista":null}']) {
      expect(parseContatoConfig(v)).toEqual({
        motorista: ambos,
        empresa: ambos,
        colaborador: ambos,
      });
    }
  });

  it("aplica a regra de cada tipo de conta e nunca limita o admin", () => {
    const c = { motorista: soSistema, empresa: soWhats, colaborador: nenhum };
    expect(parseContatoConfig(JSON.stringify(c))).toEqual(c);
    expect(resolveContato("motorista", c, {})).toEqual(soSistema);
    expect(resolveContato("empresa", c, {})).toEqual(soWhats);
    expect(resolveContato("colaborador", c, {})).toEqual(nenhum);
    expect(resolveContato("admin", c, {})).toEqual(ambos);
  });

  it("respeita a escolha da entrega, mas a regra geral manda no conflito", () => {
    const c = { motorista: soSistema, empresa: ambos, colaborador: ambos };
    const entregaSoWhats = { contato_whatsapp: true, contato_sistema: false };
    expect(resolveContato("empresa", c, entregaSoWhats)).toEqual(soWhats);
    expect(resolveContato("motorista", c, entregaSoWhats)).toEqual(soSistema);
  });
});

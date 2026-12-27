// Quem vê cada forma de contato nas entregas. Módulo puro: usado no servidor, nas telas e nos testes.

export type ContatoOpcoes = { whatsapp: boolean; sistema: boolean };
export const CONTATO_PUBLICOS = ["motorista", "empresa", "colaborador"] as const;
export type ContatoPublico = (typeof CONTATO_PUBLICOS)[number];
export type ContatoConfig = Record<ContatoPublico, ContatoOpcoes>;

const AMBOS: ContatoOpcoes = { whatsapp: true, sistema: true };

/** Sem configuração salva (ou com valor inválido), as duas opções aparecem para todos. */
export function parseContatoConfig(value: string | null | undefined): ContatoConfig {
  let raw: Partial<Record<string, Partial<ContatoOpcoes> | null>> = {};
  try {
    const parsed: unknown = JSON.parse(value || "{}");
    if (parsed && typeof parsed === "object") raw = parsed as typeof raw;
  } catch {
    // valor corrompido: usa o padrão
  }
  const pick = (k: ContatoPublico): ContatoOpcoes => ({
    whatsapp: raw[k]?.whatsapp !== false,
    sistema: raw[k]?.sistema !== false,
  });
  return {
    motorista: pick("motorista"),
    empresa: pick("empresa"),
    colaborador: pick("colaborador"),
  };
}

/** O que a configuração geral libera para um tipo de conta. O admin vê sempre as duas. */
export function contatoLiberado(type: string, config: ContatoConfig): ContatoOpcoes {
  return CONTATO_PUBLICOS.includes(type as ContatoPublico) ? config[type as ContatoPublico] : AMBOS;
}

/**
 * Junta a regra geral com a escolha feita na entrega. A regra geral manda: se as duas
 * não tiverem nada em comum, vale a geral, para a entrega não ficar sem contato.
 */
export function resolveContato(
  type: string,
  config: ContatoConfig,
  entrega: { contato_whatsapp?: boolean | null; contato_sistema?: boolean | null },
): ContatoOpcoes {
  const geral = contatoLiberado(type, config);
  const juntos = {
    whatsapp: geral.whatsapp && entrega.contato_whatsapp !== false,
    sistema: geral.sistema && entrega.contato_sistema !== false,
  };
  return juntos.whatsapp || juntos.sistema ? juntos : geral;
}

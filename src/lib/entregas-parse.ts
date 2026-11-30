import { z } from "zod";

// Lê o texto colado ("CAMPO: valor" ou "CAMPO - valor", em qualquer ordem) e devolve os campos da entrega.
export type EntregaFields = {
  estado_origem: string;
  cidade_origem: string;
  estado_destino: string;
  cidade_destino: string;
  veiculo: string;
  carroceria: string;
  codigo: string;
  valor: string;
  forma_pagamento: string;
  peso: string;
  material: string;
};

export const EMPTY_ENTREGA: EntregaFields = {
  estado_origem: "",
  cidade_origem: "",
  estado_destino: "",
  cidade_destino: "",
  veiculo: "",
  carroceria: "",
  codigo: "",
  valor: "",
  forma_pagamento: "",
  peso: "",
  material: "",
};

const optionalField = (max: number) => z.string().trim().max(max).default("");

/** Campos ausentes permanecem vazios; o código é gerado pelo formulário. */
export const entregaSchema = z.object({
  estado_origem: optionalField(60),
  cidade_origem: optionalField(120),
  estado_destino: optionalField(60),
  cidade_destino: optionalField(120),
  veiculo: optionalField(120),
  carroceria: optionalField(120),
  codigo: z.string().trim().min(1).max(60),
  valor: optionalField(200),
  forma_pagamento: optionalField(200),
  peso: optionalField(120),
  material: optionalField(300),
});

/** Gera um código de cliente no formato TT0000. */
export function gerarCodigo(): string {
  return `TT${Math.floor(1000 + Math.random() * 9000)}`;
}

const norm = (s: string) =>
  s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/\s+/g, " ").trim();

/** O código automático identifica a entrega, mas não diferencia fretes iguais. */
export const ENTREGA_CONTENT_FIELDS = [
  "estado_origem", "cidade_origem", "estado_destino", "cidade_destino",
  "veiculo", "carroceria", "valor", "forma_pagamento", "peso", "material",
] as const satisfies readonly (keyof EntregaFields)[];

export function sameEntregaContent(a: EntregaFields, b: EntregaFields): boolean {
  const normalize = (value: string) => value.trim().replace(/\s+/g, " ").toLowerCase();
  return ENTREGA_CONTENT_FIELDS.every((field) => normalize(a[field] ?? "") === normalize(b[field] ?? ""));
}

type Target = keyof EntregaFields | "origem" | "destino";

function targetFor(label: string): Target | null {
  const has = (w: string) => label.includes(w);
  if (has("ORIGEM")) return has("ESTADO") || label === "UF ORIGEM" ? "estado_origem" : has("CIDADE") ? "cidade_origem" : "origem";
  if (has("DESTINO")) return has("ESTADO") || label === "UF DESTINO" ? "estado_destino" : has("CIDADE") ? "cidade_destino" : "destino";
  if (has("CARROCERIA")) return "carroceria";
  if (has("VEICULO")) return "veiculo";
  if (has("PESO")) return "peso";
  if (has("PAGAMENTO")) return "forma_pagamento";
  if (has("VALOR") || has("FRETE")) return "valor";
  if (has("MATERIAL") || has("MERCADORIA") || has("PRODUTO") || has("CARGA")) return "material";
  if (has("COD")) return "codigo";
  return null;
}

/** "ARARIPINA-PE", "Araripina/PE" ou "Araripina PE" → cidade + UF. */
function splitCidadeUf(v: string): { cidade: string; uf: string } {
  const m = v.match(/^(.*?)\s*[-/,–]?\s*\b([A-Za-z]{2})$/);
  if (m && m[1].trim()) return { cidade: m[1].trim(), uf: m[2].toUpperCase() };
  return { cidade: v.trim(), uf: "" };
}

export function parseEntregaText(text: string): Partial<EntregaFields> {
  const out: Partial<EntregaFields> = {};
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/[*_]/g, "").trim();
    const m = line.match(/^(.+?)\s*(?::|=|\s[-–]\s|[-–](?=\s))\s*(.+)$/) ?? line.match(/^(.+?)\s*[:\-–=]\s*(.+)$/);
    if (!m) continue;
    const target = targetFor(norm(m[1]));
    const value = m[2].trim();
    if (!target || !value || /^selecionar\.*$/i.test(value) || /^digite o c[oó]digo\.?$/i.test(value)) continue;
    if (target === "origem" || target === "destino") {
      const { cidade, uf } = splitCidadeUf(value);
      out[target === "origem" ? "cidade_origem" : "cidade_destino"] = cidade;
      if (uf) out[target === "origem" ? "estado_origem" : "estado_destino"] = uf;
    } else {
      out[target] = value;
    }
  }
  return out;
}

export function entregaText(e: EntregaFields): string {
  const v = (s: string | null | undefined) => (s && s.trim()) || "Não informado";
  return [
    `CÓDIGO CLIENTE - ${v(e.codigo)}`,
    `ORIGEM - ${e.cidade_origem}-${e.estado_origem}`,
    `DESTINO - ${e.cidade_destino}-${e.estado_destino}`,
    `VALOR - ${v(e.valor)}`,
    `FORMA DE PAGAMENTO - ${v(e.forma_pagamento)}`,
    `TIPO DE VEÍCULO - ${v(e.veiculo)}`,
    `TIPO DE CARROCERIA - ${v(e.carroceria)}`,
    `PESO SUPORTADO - ${v(e.peso)}`,
    `MATERIAL - ${v(e.material)}`,
  ].join("\n");
}

// Lê o texto colado no formato "CAMPO: valor" e devolve os campos da entrega.
export type EntregaFields = {
  estado_origem: string;
  cidade_origem: string;
  estado_destino: string;
  cidade_destino: string;
  veiculo: string;
  carroceria: string;
  codigo: string;
};

export const EMPTY_ENTREGA: EntregaFields = {
  estado_origem: "",
  cidade_origem: "",
  estado_destino: "",
  cidade_destino: "",
  veiculo: "",
  carroceria: "",
  codigo: "",
};

const norm = (s: string) =>
  s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/\s+/g, " ").trim();

const LABELS: Array<[string, keyof EntregaFields]> = [
  ["ESTADO DE ORIGEM", "estado_origem"],
  ["CIDADE DE ORIGEM", "cidade_origem"],
  ["ESTADO DE DESTINO", "estado_destino"],
  ["CIDADE DE DESTINO", "cidade_destino"],
  ["VEICULO", "veiculo"],
  ["CARROCERIA", "carroceria"],
  ["CODIGO", "codigo"],
];

export function parseEntregaText(text: string): Partial<EntregaFields> {
  const out: Partial<EntregaFields> = {};
  for (const raw of text.split(/\r?\n/)) {
    const idx = raw.indexOf(":");
    if (idx < 0) continue;
    const label = norm(raw.slice(0, idx).replace(/[*_]/g, ""));
    const value = raw.slice(idx + 1).replace(/[*_]/g, "").trim();
    const hit = LABELS.find(([l]) => label === l || label.endsWith(l));
    if (hit && value && !/^selecionar\.*$/i.test(value) && !/^digite o c[oó]digo\.?$/i.test(value)) {
      out[hit[1]] = value;
    }
  }
  return out;
}

export function entregaText(e: EntregaFields): string {
  return [
    `ESTADO DE ORIGEM: ${e.estado_origem}`,
    `CIDADE DE ORIGEM: ${e.cidade_origem}`,
    `ESTADO DE DESTINO: ${e.estado_destino}`,
    `CIDADE DE DESTINO: ${e.cidade_destino}`,
    `VEÍCULO: ${e.veiculo}`,
    `CARROCERIA: ${e.carroceria}`,
    `CÓDIGO: ${e.codigo}`,
  ].join("\n");
}

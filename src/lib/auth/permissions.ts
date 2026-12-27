// Regras de quem pode alterar cadastros. Módulo puro: usado no servidor e nos testes.

export type AccountType = "admin" | "colaborador" | "empresa" | "motorista";
export type Account = { id: string; type: string };
export type ProfilePatchRow = Record<string, string | boolean | null>;

/** Colunas que podem ser editadas pelas telas de perfil. */
const EDITABLE_COLUMNS = new Set([
  "name",
  "whatsapp",
  "cpf",
  "cnpj",
  "cidade",
  "estado",
  "foto_url",
  "placa",
  "tipo_veiculo",
  "rntrc",
  "carroceria",
  "peso",
  "nome_fantasia",
  "perfil_empresa",
  "site_rede_social",
]);

export function isStaffType(type: string | undefined): boolean {
  return type === "admin" || type === "colaborador";
}

function isClientType(type: unknown): boolean {
  return type === "empresa" || type === "motorista";
}

/** Admin altera qualquer conta; a equipe de apoio só clientes; o resto só a si mesmo. */
export function canManageAccount(caller: Account, target: Account): boolean {
  if (caller.id === target.id) return true;
  if (caller.type === "admin") return true;
  return caller.type === "colaborador" && isClientType(target.type);
}

/**
 * Devolve só o que pode ser gravado, ou lança erro quando o pedido não é permitido.
 * O tipo só muda entre empresa e motorista, e só pelas mãos da equipe: ninguém vira
 * admin ou equipe de apoio por aqui. O bloqueio ("active") tem função própria.
 */
export function allowedProfilePatch(
  caller: Account,
  target: Account,
  patch: ProfilePatchRow,
): ProfilePatchRow {
  if (!canManageAccount(caller, target)) {
    throw new Error("Você não tem permissão para editar este perfil.");
  }
  const allowed: ProfilePatchRow = {};
  for (const [column, value] of Object.entries(patch)) {
    if (EDITABLE_COLUMNS.has(column)) {
      allowed[column] = value;
    } else if (column === "type") {
      if (value === target.type) continue;
      const ok = isStaffType(caller.type) && isClientType(target.type) && isClientType(value);
      if (!ok) throw new Error("Não é permitido alterar o tipo desta conta.");
      allowed.type = value;
    } else {
      throw new Error("Este campo não pode ser alterado.");
    }
  }
  return allowed;
}

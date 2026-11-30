-- Entregas cadastradas pela equipe; o script entregas-regras.sql inativa após 2 dias sem excluir.
-- Execute uma vez no SQL Editor do banco externo (blyx).
create table if not exists public.entregas (
  id uuid primary key default gen_random_uuid(),
  estado_origem text not null,
  cidade_origem text not null,
  estado_destino text not null,
  cidade_destino text not null,
  veiculo text not null,
  carroceria text not null,
  codigo text not null,
  created_at timestamptz not null default now()
);
create index if not exists entregas_created_idx on public.entregas(created_at desc);

grant all on public.entregas to service_role;
alter table public.entregas enable row level security;
-- Sem políticas: leitura e gravação passam somente pelo servidor (chave de serviço),
-- que confere se o usuário está logado (leitura) ou é admin (gravação).

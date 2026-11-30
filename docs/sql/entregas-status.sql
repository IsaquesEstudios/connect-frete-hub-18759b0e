-- Execute no banco externo do site, após os scripts anteriores de entregas.
-- Entregas existentes e novos cadastros começam ativos.
alter table public.entregas
  add column if not exists active boolean not null default true;
grant all on public.entregas to service_role;
alter table public.entregas enable row level security;
-- O acesso permanece pelo servidor, que valida a sessão e a permissão de admin.
-- ============================================================================
--  PERMISSÕES DE CONTAS E MENSAGENS
--  Execute uma vez no SQL Editor do banco do site (blyx), DEPOIS de publicar a
--  versão do site que acompanha este arquivo. Pode ser executado de novo sem problema.
--
--  O que muda para quem acessa o banco direto pelo navegador:
--   * ninguém altera tipo, bloqueio, código ou dados de conta: isso passa só pelo servidor;
--   * a equipe de apoio lê apenas as próprias conversas (o admin continua lendo todas);
--   * clientes não gravam mensagens direto no banco nem alteram o texto das já enviadas.
--  Nenhum dado é apagado. Se algo falhar, nada é aplicado (transação única).
--
--  Para desfazer: execute de novo docs/sql/performance-cpu.sql e depois
--    grant insert, update, delete on public.profiles, public.messages to authenticated;
-- ============================================================================
begin;

create schema if not exists private;
grant usage on schema private to authenticated, service_role;

create or replace function private.is_staff(_user_id uuid)
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select exists (
    select 1 from public.profiles
    where id = _user_id and type::text in ('admin', 'colaborador') and active is not false
  );
$$;

create or replace function private.is_admin(_user_id uuid)
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select exists (
    select 1 from public.profiles
    where id = _user_id and type::text = 'admin' and active is not false
  );
$$;

revoke all on function private.is_staff(uuid), private.is_admin(uuid) from public, anon;
grant execute on function private.is_staff(uuid), private.is_admin(uuid) to authenticated, service_role;

-- Regras antigas com outros nomes continuariam valendo (elas se somam): remove todas.
do $$
declare r record;
begin
  for r in select tablename, policyname from pg_policies
           where schemaname = 'public' and tablename in ('profiles', 'messages')
  loop
    execute format('drop policy %I on public.%I', r.policyname, r.tablename);
  end loop;
end $$;

alter table public.profiles enable row level security;
alter table public.messages enable row level security;

-- ------------------------------ profiles ------------------------------------
revoke all on public.profiles from anon, authenticated;
grant select on public.profiles to authenticated;
-- Única coluna que o navegador grava direto: o "visto por último".
grant update (last_seen_at) on public.profiles to authenticated;
grant all on public.profiles to service_role;

create policy profiles_select_access on public.profiles
  for select to authenticated
  using (
    id = (select auth.uid())
    or type::text in ('admin', 'colaborador')
    or (select private.is_staff((select auth.uid())))
  );

create policy profiles_update_last_seen on public.profiles
  for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

-- ------------------------------ messages ------------------------------------
revoke all on public.messages from anon, authenticated;
grant select, insert, delete on public.messages to authenticated;
grant update (read_by_admin, read_by_user) on public.messages to authenticated;
grant all on public.messages to service_role;

create policy messages_select_access on public.messages
  for select to authenticated
  using (
    from_user_id = (select auth.uid())
    or to_user_id = (select auth.uid())
    or (select private.is_admin((select auth.uid())))
  );

-- Só o envio em massa da equipe grava direto; as demais mensagens passam pelo servidor.
create policy messages_insert_staff on public.messages
  for insert to authenticated
  with check (
    from_user_id = (select auth.uid())
    and (select private.is_staff((select auth.uid())))
  );

create policy messages_mark_read on public.messages
  for update to authenticated
  using (to_user_id = (select auth.uid()))
  with check (to_user_id = (select auth.uid()));

create policy messages_delete_staff on public.messages
  for delete to authenticated
  using (
    (select private.is_admin((select auth.uid())))
    or (
      (from_user_id = (select auth.uid()) or to_user_id = (select auth.uid()))
      and (select private.is_staff((select auth.uid())))
    )
  );

notify pgrst, 'reload schema';
commit;

-- Confira quem tem acesso de equipe hoje. Bloqueie quem você não reconhecer.
select p.user_number, p.type, p.name, u.email, p.active, p.created_at
from public.profiles p
left join auth.users u on u.id = p.id
where p.type::text in ('admin', 'colaborador')
order by p.type::text, p.created_at;

-- ============================================================================
--  SV LOGÍSTICA: TODO O SQL DO SITE, NA ORDEM CERTA
--
--  Onde: Supabase, projeto blyxvehtkkhmuqylashi, SQL Editor.
--  Quando: DEPOIS de publicar a versão do site que acompanha este arquivo.
--  Como: cole o arquivo inteiro e clique em Run.
--
--   * Substitui todos os outros arquivos de docs/sql. Não é preciso rodar nenhum deles.
--   * Pode ser executado mesmo que parte já tenha sido rodada, e mais de uma vez.
--   * Não apaga contas, mensagens nem entregas. O aviso de "destructive operation" do
--     Supabase aparece porque regras de acesso antigas são trocadas pelas novas.
--   * Se algo falhar, nada é aplicado: copie a mensagem de erro inteira.
--   * No fim aparece a lista de quem tem acesso de equipe. Confira os nomes.
-- ============================================================================
begin;


-- ============================================================================
-- 1. Colunas de contas e mensagens
-- ============================================================================
alter table public.profiles add column if not exists active boolean not null default true;
alter table public.profiles add column if not exists peso text;

alter table public.messages
  add column if not exists reply_to uuid references public.messages (id) on delete set null,
  add column if not exists reply_body text,
  add column if not exists reply_from text;

-- ============================================================================
-- 2. Quem é da equipe e quem é admin (contas bloqueadas não contam)
-- ============================================================================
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

-- ============================================================================
-- 3. Índices, para as telas abrirem rápido
-- ============================================================================
create index if not exists messages_from_user_created_idx on public.messages (from_user_id, created_at desc);
create index if not exists messages_to_user_created_idx on public.messages (to_user_id, created_at desc);
create index if not exists messages_created_at_idx on public.messages (created_at desc);
create index if not exists messages_conversation_created_idx on public.messages (conversation_id, created_at desc);
create index if not exists messages_reply_to_idx on public.messages (reply_to);
create index if not exists profiles_id_type_idx on public.profiles (id, type);

CREATE INDEX IF NOT EXISTS broadcast_messages_tag_id_idx
  ON public.broadcast_messages (tag_id);

CREATE INDEX IF NOT EXISTS conversation_tags_tag_id_idx
  ON public.conversation_tags (tag_id);

CREATE INDEX IF NOT EXISTS messages_from_user_id_idx
  ON public.messages (from_user_id);

CREATE INDEX IF NOT EXISTS messages_to_user_id_idx
  ON public.messages (to_user_id);



-- Filtro de etiquetas por conversa (painel admin)
CREATE INDEX IF NOT EXISTS conversation_tags_conversation_idx
  ON public.conversation_tags (conversation_id);

-- Tabela de usuários e métricas
CREATE INDEX IF NOT EXISTS profiles_type_idx
  ON public.profiles (type);

CREATE INDEX IF NOT EXISTS profiles_last_seen_idx
  ON public.profiles (last_seen_at DESC NULLS LAST);

CREATE INDEX IF NOT EXISTS profiles_created_at_idx
  ON public.profiles (created_at DESC);

-- Histórico de envios em massa (hoje dá timeout)
CREATE INDEX IF NOT EXISTS broadcast_messages_sent_at_idx
  ON public.broadcast_messages (sent_at DESC);

-- Não lidas por destinatário (badge de mensagens)
CREATE INDEX IF NOT EXISTS messages_unread_admin_idx
  ON public.messages (to_user_id, created_at DESC)
  WHERE read_by_admin = false;

CREATE INDEX IF NOT EXISTS messages_unread_user_idx
  ON public.messages (to_user_id, created_at DESC)
  WHERE read_by_user = false;

-- ============================================================================
-- 4. Respostas dos chats públicos
-- ============================================================================
create table if not exists public.chat_leads (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('motorista', 'carga')),
  nome text not null,
  whatsapp text not null,
  origem text,
  destino text,
  tipo_veiculo text,
  carroceria text,
  peso text,
  valor text,
  material text,
  forma_pagamento text,
  info_extra text,
  created_at timestamptz not null default now()
);
create index if not exists chat_leads_kind_created_idx on public.chat_leads(kind, created_at desc);

grant select, delete on public.chat_leads to authenticated;
grant all on public.chat_leads to service_role;

alter table public.chat_leads enable row level security;

-- Gravação é feita pelo servidor (chave de serviço). Leitura só para a equipe.
drop policy if exists chat_leads_staff_read on public.chat_leads;
create policy chat_leads_staff_read on public.chat_leads
  for select to authenticated using (private.is_staff((select auth.uid())));
drop policy if exists chat_leads_staff_delete on public.chat_leads;
create policy chat_leads_staff_delete on public.chat_leads
  for delete to authenticated using (private.is_staff((select auth.uid())));

-- ============================================================================
-- 5. Entregas
-- ============================================================================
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
alter table public.entregas
  add column if not exists valor text not null default '',
  add column if not exists forma_pagamento text not null default '',
  add column if not exists peso text not null default '',
  add column if not exists material text not null default '',
  add column if not exists created_by uuid,
  add column if not exists active boolean not null default true,
  add column if not exists contato_whatsapp boolean not null default true,
  add column if not exists contato_sistema boolean not null default true,
  add column if not exists lote uuid;
create index if not exists entregas_created_idx on public.entregas (created_at desc);

-- Sem políticas: o navegador não acessa a tabela, só o servidor do site.
revoke all on public.entregas from anon, authenticated;
grant all on public.entregas to service_role;
alter table public.entregas enable row level security;

-- Impede cadastrar duas entregas iguais (linhas do mesmo cadastro em massa podem repetir).
create or replace function public.entrega_content_key(data jsonb)
returns text[] language sql immutable set search_path = public, pg_temp as $$
  select array_agg(lower(trim(regexp_replace(coalesce(data ->> field, ''), '\s+', ' ', 'g'))) order by position)
  from unnest(array[
    'estado_origem', 'cidade_origem', 'estado_destino', 'cidade_destino',
    'veiculo', 'carroceria', 'valor', 'forma_pagamento', 'peso', 'material'
  ]) with ordinality as fields(field, position);
$$;
revoke all on function public.entrega_content_key(jsonb) from public, anon, authenticated;
grant execute on function public.entrega_content_key(jsonb) to service_role;

create or replace function public.reject_duplicate_entrega()
returns trigger language plpgsql volatile set search_path = public, pg_temp as $$
begin
  perform pg_advisory_xact_lock(7302244);
  if TG_OP = 'UPDATE' then
    if public.entrega_content_key(to_jsonb(new)) = public.entrega_content_key(to_jsonb(old)) then
      return new;
    end if;
  end if;
  -- Linhas do mesmo lote (cadastro em massa) podem ser iguais entre si.
  if exists (
    select 1 from public.entregas e where e.id <> new.id
      and (new.lote is null or e.lote is distinct from new.lote)
      and public.entrega_content_key(to_jsonb(e)) = public.entrega_content_key(to_jsonb(new))
  ) then
    raise exception using errcode = '23505',
      message = 'Já existe uma entrega com todos esses dados. Altere as informações para cadastrar outro frete.';
  end if;
  return new;
end;
$$;
revoke all on function public.reject_duplicate_entrega() from public, anon, authenticated;
grant execute on function public.reject_duplicate_entrega() to service_role;

drop trigger if exists entregas_reject_duplicate on public.entregas;
create trigger entregas_reject_duplicate
before insert or update of estado_origem, cidade_origem, estado_destino, cidade_destino,
  veiculo, carroceria, valor, forma_pagamento, peso, material
on public.entregas for each row execute function public.reject_duplicate_entrega();

update public.entregas set active = false
where active = true and created_at <= now() - interval '2 days';

-- Inativa sozinho a cada minuto. Sem o pg_cron o site continua escondendo as vencidas.
do $$
begin
  create extension if not exists pg_cron with schema pg_catalog;
  perform cron.schedule(
    'entregas-inativar-vencidas', '* * * * *',
    $job$update public.entregas set active = false where active = true and created_at <= now() - interval '2 days'$job$
  );
exception when others then
  raise warning 'Agendamento não criado (%). Ative a extensão pg_cron e rode de novo.', sqlerrm;
end $$;

-- ============================================================================
-- 6. Configurações do site (links, mensagens rápidas e contato das entregas)
-- ============================================================================
create table if not exists public.app_settings (
  key text primary key,
  value text not null default ''
);
-- Só o servidor do site lê e grava.
revoke all on public.app_settings from anon, authenticated;
grant all on public.app_settings to service_role;
alter table public.app_settings enable row level security;

-- ============================================================================
-- 7. Arquivos e atualização do chat na hora
-- ============================================================================
do $$
begin
  if to_regclass('storage.buckets') is not null then
    insert into storage.buckets (id, name, public) values ('chat-media', 'chat-media', true)
    on conflict (id) do nothing;
  end if;

  if exists (select 1 from pg_publication where pubname = 'supabase_realtime' and not puballtables)
     and not exists (
       select 1 from pg_publication_tables
       where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'messages'
     )
  then
    alter publication supabase_realtime add table public.messages;
  end if;
end $$;

-- ============================================================================
-- 8. Etiquetas e envios em massa: só a equipe
-- ============================================================================
-- Remove antes as regras antigas, inclusive com outros nomes, porque elas se somam.
do $$
declare r record;
begin
  for r in select tablename, policyname from pg_policies
           where schemaname = 'public'
             and tablename in ('tags', 'conversation_tags', 'broadcast_messages')
  loop
    execute format('drop policy %I on public.%I', r.policyname, r.tablename);
  end loop;
end $$;
alter table public.tags enable row level security;
alter table public.conversation_tags enable row level security;
alter table public.broadcast_messages enable row level security;

-- -------------------------------- tags --------------------------------------

CREATE POLICY tags_select_access ON public.tags
  FOR SELECT TO authenticated
  USING (true);

CREATE POLICY tags_insert_staff ON public.tags
  FOR INSERT TO authenticated
  WITH CHECK ((select private.is_staff((select auth.uid()))));

CREATE POLICY tags_update_staff ON public.tags
  FOR UPDATE TO authenticated
  USING ((select private.is_staff((select auth.uid()))))
  WITH CHECK ((select private.is_staff((select auth.uid()))));

CREATE POLICY tags_delete_staff ON public.tags
  FOR DELETE TO authenticated
  USING ((select private.is_staff((select auth.uid()))));


-- --------------------------- conversation_tags ------------------------------

CREATE POLICY conversation_tags_select_staff ON public.conversation_tags
  FOR SELECT TO authenticated
  USING ((select private.is_staff((select auth.uid()))));

CREATE POLICY conversation_tags_insert_staff ON public.conversation_tags
  FOR INSERT TO authenticated
  WITH CHECK ((select private.is_staff((select auth.uid()))));

CREATE POLICY conversation_tags_update_staff ON public.conversation_tags
  FOR UPDATE TO authenticated
  USING ((select private.is_staff((select auth.uid()))))
  WITH CHECK ((select private.is_staff((select auth.uid()))));

CREATE POLICY conversation_tags_delete_staff ON public.conversation_tags
  FOR DELETE TO authenticated
  USING ((select private.is_staff((select auth.uid()))));


-- --------------------------- broadcast_messages -----------------------------

CREATE POLICY broadcast_messages_select_staff ON public.broadcast_messages
  FOR SELECT TO authenticated
  USING ((select private.is_staff((select auth.uid()))));

CREATE POLICY broadcast_messages_insert_staff ON public.broadcast_messages
  FOR INSERT TO authenticated
  WITH CHECK ((select private.is_staff((select auth.uid()))));

CREATE POLICY broadcast_messages_update_staff ON public.broadcast_messages
  FOR UPDATE TO authenticated
  USING ((select private.is_staff((select auth.uid()))))
  WITH CHECK ((select private.is_staff((select auth.uid()))));

CREATE POLICY broadcast_messages_delete_staff ON public.broadcast_messages
  FOR DELETE TO authenticated
  USING ((select private.is_staff((select auth.uid()))));

-- ============================================================================
-- 9. Contas e mensagens: quem pode ler e gravar
-- ============================================================================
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

analyze public.profiles;
analyze public.messages;

-- Confira quem tem acesso de equipe hoje. Bloqueie quem você não reconhecer.
select p.user_number, p.type, p.name, u.email, p.active, p.created_at
from public.profiles p
left join auth.users u on u.id = p.id
where p.type::text in ('admin', 'colaborador')
order by p.type::text, p.created_at;

-- Execute no banco externo do site depois dos outros scripts de entregas.
-- Preserva todas as linhas existentes, inclusive duplicidades antigas.
begin;

alter table public.entregas add column if not exists active boolean not null default true;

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
  -- Serializa verificações concorrentes; o código e o autor não diferenciam fretes.
  perform pg_advisory_xact_lock(7302244);
  if TG_OP = 'UPDATE' then
    if public.entrega_content_key(to_jsonb(new)) = public.entrega_content_key(to_jsonb(old)) then
      return new;
    end if;
  end if;
  if exists (
    select 1 from public.entregas e where e.id <> new.id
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
commit;

-- Job SQL puro: não utiliza callbacks HTTP nem credenciais do Lovable Cloud.
-- Executa a cada minuto; leituras do app também verificam o limite exato de 48 horas.
create extension if not exists pg_cron with schema pg_catalog;
select cron.schedule(
  'entregas-inativar-vencidas', '* * * * *',
  $$update public.entregas set active = false where active = true and created_at <= now() - interval '2 days'$$
);
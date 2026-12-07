-- Execute no banco externo do site depois de entregas-regras.sql.
-- Adiciona as opções de contato e permite cadastro em massa com blocos repetidos.
begin;

alter table public.entregas add column if not exists contato_whatsapp boolean not null default true;
alter table public.entregas add column if not exists contato_sistema boolean not null default true;
alter table public.entregas add column if not exists lote uuid;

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

commit;

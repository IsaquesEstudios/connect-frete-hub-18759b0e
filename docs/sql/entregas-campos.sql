-- Novos campos das entregas. Execute uma vez no SQL Editor do banco do site (blyx).
alter table public.entregas add column if not exists valor text not null default '';
alter table public.entregas add column if not exists forma_pagamento text not null default '';
alter table public.entregas add column if not exists peso text not null default '';
alter table public.entregas add column if not exists material text not null default '';
notify pgrst, 'reload schema';

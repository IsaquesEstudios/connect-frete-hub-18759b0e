-- Guarda quem cadastrou cada entrega. Execute uma vez no SQL Editor do banco do site (blyx).
alter table public.entregas add column if not exists created_by uuid;
notify pgrst, 'reload schema';

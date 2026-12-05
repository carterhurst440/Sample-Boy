alter table public.melodies add column if not exists tune real;
alter table public.rhythms add column if not exists pfx jsonb;

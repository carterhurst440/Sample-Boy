-- tags for bulk-imported sounds (Splice packs etc.)
alter table public.samples
  add column if not exists category text,
  add column if not exists bpm real,
  add column if not exists key text,
  add column if not exists loop boolean,
  add column if not exists pack text,
  add column if not exists bytes bigint,
  add column if not exists src_name text;
create index if not exists samples_user_src_idx on public.samples(user_id, src_name);

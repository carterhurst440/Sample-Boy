-- sections: loops built from layered melodies + rhythms (user-level)
create table if not exists public.sections (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  project_id uuid, name text not null default 'Section', len int not null default 64,
  layers jsonb not null default '[]'::jsonb, bpm real,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now());
alter table public.sections enable row level security;
create policy "own sections" on public.sections for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create index if not exists sections_user_idx on public.sections(user_id, updated_at desc);

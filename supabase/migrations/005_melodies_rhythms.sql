-- user-level libraries of melodies and rhythms (project-agnostic; project_id = where it was made)
create table if not exists public.melodies (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  project_id uuid, name text not null default 'Melody', sample_id text,
  len int not null default 32, notes jsonb not null default '[]'::jsonb, chords jsonb,
  key text, bpm real, prompt text,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now());
create table if not exists public.rhythms (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  project_id uuid, name text not null default 'Rhythm',
  pads jsonb not null default '[]'::jsonb, hits jsonb not null default '[]'::jsonb,
  len int not null default 64, res int not null default 2, bpm real,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now());
alter table public.melodies enable row level security;
alter table public.rhythms enable row level security;
create policy "own melodies" on public.melodies for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "own rhythms" on public.rhythms for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create index if not exists melodies_user_idx on public.melodies(user_id, updated_at desc);
create index if not exists rhythms_user_idx on public.rhythms(user_id, updated_at desc);

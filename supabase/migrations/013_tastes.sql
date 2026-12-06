create table if not exists public.tastes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title text not null, artist text, key text, tonic int, mode text, bpm real, section text,
  progression jsonb not null default '[]'::jsonb, hook jsonb not null default '{}'::jsonb,
  tags text[] not null default '{}', sources jsonb not null default '[]'::jsonb, confidence text,
  active boolean not null default true,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now());
alter table public.tastes enable row level security;
create policy "own tastes" on public.tastes for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create index if not exists tastes_user_idx on public.tastes(user_id, updated_at desc);

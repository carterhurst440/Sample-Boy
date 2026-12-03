create table if not exists public.samples (
  id uuid primary key default gen_random_uuid(),
  name text not null, path text not null, mime text,
  root_note int, prompt text, kind text, created_at timestamptz default now());
create table if not exists public.projects (
  id uuid primary key, name text not null, data jsonb not null,
  updated_at timestamptz default now());
alter table public.samples enable row level security;
alter table public.projects enable row level security;
create policy "sd samples" on public.samples for all to anon using (true) with check (true);
create policy "sd projects" on public.projects for all to anon using (true) with check (true);
insert into storage.buckets (id, name, public) values ('samples','samples',true) on conflict do nothing;
create policy "sd upload" on storage.objects for insert to anon with check (bucket_id = 'samples');
create policy "sd read" on storage.objects for select to anon using (bucket_id = 'samples');
create policy "sd update" on storage.objects for update to anon using (bucket_id = 'samples') with check (bucket_id = 'samples');

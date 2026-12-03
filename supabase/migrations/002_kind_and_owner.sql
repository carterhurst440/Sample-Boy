-- Vocal takes are stored as samples with kind = 'take' (hidden from the sound library)
alter table public.samples add column if not exists kind text;

-- Ready for user accounts: every project/sample can belong to a user.
-- Null for now (no login yet). When auth is added, policies switch to auth.uid() = user_id.
alter table public.projects add column if not exists user_id uuid references auth.users(id) on delete cascade;
alter table public.projects add column if not exists created_at timestamptz default now();
alter table public.samples  add column if not exists user_id uuid references auth.users(id) on delete cascade;
create index if not exists projects_user_updated on public.projects (user_id, updated_at desc);
create index if not exists samples_user_created  on public.samples  (user_id, created_at desc);

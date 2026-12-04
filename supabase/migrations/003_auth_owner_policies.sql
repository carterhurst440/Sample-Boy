-- Logins: every project / sample / audio file belongs to the signed-in user.
alter table public.projects alter column user_id set default auth.uid();
alter table public.samples  alter column user_id set default auth.uid();

drop policy if exists "sd samples"  on public.samples;
drop policy if exists "sd projects" on public.projects;
create policy "own samples"  on public.samples  for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "own projects" on public.projects for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- Audio files are private; each user uploads under a folder named by their user id.
update storage.buckets set public = false where id = 'samples';
drop policy if exists "sd upload" on storage.objects;
drop policy if exists "sd read"   on storage.objects;
drop policy if exists "sd update" on storage.objects;
create policy "sb files insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'samples' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "sb files read" on storage.objects for select to authenticated
  using (bucket_id = 'samples' and ((storage.foldername(name))[1] = (select auth.uid())::text
         or exists (select 1 from public.samples s where s.path = storage.objects.name and s.user_id = (select auth.uid()))));
create policy "sb files update" on storage.objects for update to authenticated
  using (bucket_id = 'samples' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "sb files delete" on storage.objects for delete to authenticated
  using (bucket_id = 'samples' and (storage.foldername(name))[1] = (select auth.uid())::text);

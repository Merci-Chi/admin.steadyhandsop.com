-- Recoverable removal from the shared Outreach queue. Existing tasks and their IDs
-- remain intact. Restrictive RLS hides deleted rows even from existing admin policies.
alter table public.outreach_tasks add column if not exists deleted_at timestamptz;
alter table public.outreach_tasks add column if not exists deleted_by uuid;
alter table public.outreach_tasks enable row level security;
create policy outreach_tasks_exclude_trash on public.outreach_tasks
 as restrictive for all to public
 using (deleted_at is null)
 with check (deleted_at is null and deleted_by is null);
create index if not exists outreach_tasks_active_assignee_due
 on public.outreach_tasks(assigned_to,due_at)
 where deleted_at is null and status='open';
create index if not exists outreach_tasks_trash_idx
 on public.outreach_tasks(id) where deleted_at is not null;

-- Admin-only RPCs intentionally bypass RLS to access the otherwise hidden Trash.
-- No caller-supplied actor, no service key in the browser; use the signed-in identity.
create or replace function public.sh_admin_task_trash_list()
 returns setof public.outreach_tasks
 language plpgsql stable security definer set search_path=''
 as $$
 begin
  if auth.uid() is null or not exists(
    select 1 from public.team_permissions p
    where p.user_id=auth.uid() and p.active is true and upper(p.role)='ADMIN'
  ) then raise exception 'Administrator access required' using errcode='42501'; end if;
  return query select t.* from public.outreach_tasks t where t.deleted_at is not null;
 end $$;

create or replace function public.sh_admin_task_move_to_trash(p_ids uuid[])
 returns integer language plpgsql security definer set search_path=''
 as $$
 declare n integer; expected integer;
 begin
  if auth.uid() is null or not exists(
    select 1 from public.team_permissions p
    where p.user_id=auth.uid() and p.active is true and upper(p.role)='ADMIN'
  ) then raise exception 'Administrator access required' using errcode='42501'; end if;
  expected:=coalesce(cardinality(p_ids),0);
  if expected=0 or expected<>(select count(distinct x) from unnest(p_ids) x)
  then raise exception 'Select unique task IDs' using errcode='22023'; end if;
  update public.outreach_tasks set deleted_at=now(),deleted_by=auth.uid(),updated_at=now()
   where id=any(p_ids) and deleted_at is null;
  get diagnostics n = row_count;
  if n<>expected then raise exception 'Some tasks no longer exist or were already deleted; refresh and retry' using errcode='40001'; end if;
  return n;
 end $$;

create or replace function public.sh_admin_task_restore(p_ids uuid[])
 returns integer language plpgsql security definer set search_path=''
 as $$
 declare n integer; expected integer;
 begin
  if auth.uid() is null or not exists(
    select 1 from public.team_permissions p
    where p.user_id=auth.uid() and p.active is true and upper(p.role)='ADMIN'
  ) then raise exception 'Administrator access required' using errcode='42501'; end if;
  expected:=coalesce(cardinality(p_ids),0);
  if expected=0 or expected<>(select count(distinct x) from unnest(p_ids) x)
  then raise exception 'Select unique task IDs' using errcode='22023'; end if;
  update public.outreach_tasks set deleted_at=null,deleted_by=null,updated_at=now()
   where id=any(p_ids) and deleted_at is not null;
  get diagnostics n = row_count;
  if n<>expected then raise exception 'Some tasks no longer exist or were already restored; refresh and retry' using errcode='40001'; end if;
  return n;
 end $$;

revoke all on function public.sh_admin_task_trash_list() from public,anon,authenticated;
revoke all on function public.sh_admin_task_move_to_trash(uuid[]) from public,anon,authenticated;
revoke all on function public.sh_admin_task_restore(uuid[]) from public,anon,authenticated;
grant execute on function public.sh_admin_task_trash_list() to authenticated;
grant execute on function public.sh_admin_task_move_to_trash(uuid[]) to authenticated;
grant execute on function public.sh_admin_task_restore(uuid[]) to authenticated;

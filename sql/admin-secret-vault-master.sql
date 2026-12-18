begin;
alter table public.admin_vault_owner
  add column if not exists master_attempt_count integer not null default 0,
  add column if not exists master_attempt_window timestamptz not null default now();

grant update (master_attempt_count, master_attempt_window)
on public.admin_vault_owner to service_role;

-- Atomically allow ten master unlock attempts per owner every ten minutes.
create or replace function public.admin_vault_master_attempt(p_owner uuid)
returns boolean
language sql security invoker set search_path = ''
as $$
  with reserved as (
    update public.admin_vault_owner as o
    set master_attempt_count =
      case when o.master_attempt_window <= now() - interval '10 minutes'
        then 1 else o.master_attempt_count + 1 end,
        master_attempt_window =
      case when o.master_attempt_window <= now() - interval '10 minutes'
        then now() else o.master_attempt_window end
    where o.singleton and o.user_id = p_owner
      and (o.master_attempt_window <= now() - interval '10 minutes'
           or o.master_attempt_count < 10)
    returning 1
  )
  select exists (select 1 from reserved);
$$;
revoke all on function public.admin_vault_master_attempt(uuid)
  from public, anon, authenticated;
grant execute on function public.admin_vault_master_attempt(uuid)
  to service_role;
commit;

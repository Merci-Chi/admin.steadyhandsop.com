begin;
create table if not exists public.admin_expenses(
 id uuid primary key default gen_random_uuid(),
 expense_date date not null, merchant text not null check(length(trim(merchant)) between 1 and 200),
 category text not null check(length(trim(category)) between 1 and 100),
 amount_cents bigint not null check(amount_cents>0 and amount_cents<=100000000000),
 currency text not null default 'USD' check(currency='USD'),
 notes text, created_by uuid not null default auth.uid(), created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
create index if not exists admin_expenses_date on public.admin_expenses(expense_date desc,id);
alter table public.admin_expenses enable row level security;
revoke all on public.admin_expenses from public,anon,authenticated;
grant select,insert,update on public.admin_expenses to authenticated;
grant all on public.admin_expenses to service_role;
drop policy if exists admin_expenses_access on public.admin_expenses;
create policy admin_expenses_access on public.admin_expenses for all to authenticated
using(exists(select 1 from public.team_permissions p where p.user_id=(select auth.uid()) and p.role='ADMIN' and p.active is true))
with check(exists(select 1 from public.team_permissions p where p.user_id=(select auth.uid()) and p.role='ADMIN' and p.active is true));
-- Separate admin-only aggregates, no duplicate customer records and no phone
-- numbers or financial/identity data in the result.
create or replace function public.sh_admin_data_quality(p_actor uuid) returns jsonb language plpgsql security invoker set search_path='' as $$
declare result jsonb;
begin
 perform crm_dnc_private.admin_require_actor(p_actor);
 select jsonb_build_object('crm_records',(select count(*) from public.crm),
 'legacy_records',(select count(*) from public."callcenter-leads"),
 'duplicate_numbers',(select count(*) from (select phone from crm_dnc_private.admin_phone_refs group by phone having count(*)>1) d),
 'crm_without_normalized_numbers',(select count(*) from public.crm c where crm_dnc_private.normalize_phone(c.phone) is null and crm_dnc_private.normalize_phone(c.altphone) is null),
 'crm_without_email',(select count(*) from public.crm where nullif(trim(email),'') is null),
 'unassigned',(select count(*) from public.crm where assigned_user_id is null),
 'suppressed',(select count(*) from crm_dnc_private.suppressed_phones)) into result;
 return result;
end $$;
revoke all on function public.sh_admin_data_quality(uuid) from public,anon,authenticated;
grant execute on function public.sh_admin_data_quality(uuid) to service_role;
commit;

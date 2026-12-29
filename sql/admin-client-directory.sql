-- Stable references; no customer/provider records are copied or deleted.
begin;
create table if not exists public.admin_client_links (
 client_id uuid not null references public.admin_client_records(id) on delete cascade,
 source text not null check(source in ('auth_user','square_customer','square_record','crm')),
 external_id text not null check(length(external_id) between 1 and 200),
 created_at timestamptz not null default now(),
 linked_by uuid,
 primary key(source,external_id)
);
create index if not exists admin_client_links_client_idx on public.admin_client_links(client_id);
alter table public.admin_client_links enable row level security;
revoke all on public.admin_client_links from public,anon,authenticated;
grant select on public.admin_client_links to authenticated;
grant all on public.admin_client_links to service_role;
drop policy if exists admin_client_links_read on public.admin_client_links;
create policy admin_client_links_read on public.admin_client_links for select to authenticated using (
 exists(select 1 from public.team_permissions p where p.user_id=(select auth.uid()) and p.role='ADMIN' and p.active is true)
);
insert into public.admin_client_links(client_id,source,external_id)
select distinct on (portal_user_id) id,'auth_user',portal_user_id::text from public.admin_client_records where portal_user_id is not null order by portal_user_id,created_at,id on conflict do nothing;

create table if not exists public.admin_square_customers (
 customer_id text primary key,
 name text, company text, email text, phone text,
 provider_updated_at timestamptz,
 synced_at timestamptz not null default now()
);
alter table public.admin_square_customers enable row level security;
revoke all on public.admin_square_customers from public,anon,authenticated;
grant all on public.admin_square_customers to service_role;

-- Atomic create/link. Called only by the authenticated administrator Edge Function.
create or replace function public.sh_admin_attach_client(p_actor uuid,p_client uuid,p_source text,p_external text,p_fields jsonb,p_related jsonb default '[]'::jsonb)
returns uuid language plpgsql security invoker set search_path='' as $$
declare target uuid:=p_client; existing uuid; rec record; primary_user uuid;
begin
 if not exists(select 1 from public.team_permissions where user_id=p_actor and role='ADMIN' and active is true) then raise exception 'Active administrator required'; end if;
 if p_source not in ('auth_user','square_customer','square_record','crm') or length(p_external) not between 1 and 200 then raise exception 'Invalid source'; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_source||':'||p_external,0));
 select client_id into existing from public.admin_client_links where source=p_source and external_id=p_external;
 if existing is not null then
  if target is not null and target<>existing then raise exception 'Record is already linked to a different client';end if;
  return existing;
 end if;
 if target is null then
  if nullif(trim(p_fields->>'company_name'),'') is null then raise exception 'Business name is required';end if;
  insert into public.admin_client_records(company_name,contact_name,email,phone,site_url,site_status,hosting_plan,billing_status)
   values(left(trim(p_fields->>'company_name'),200),nullif(left(p_fields->>'contact_name',200),''),nullif(left(p_fields->>'email',254),''),nullif(left(p_fields->>'phone',80),''),nullif(left(p_fields->>'site_url',500),''),'onboarding','none','unknown') returning id into target;
 else
  perform 1 from public.admin_client_records where id=target for update;
  if not found then raise exception 'Client not found';end if;
 end if;
 insert into public.admin_client_links(client_id,source,external_id,linked_by) values(target,p_source,p_external,p_actor);
 -- Only unambiguous explicit foreign IDs passed by the server. A prior link is never overwritten.
 for rec in select * from jsonb_to_recordset(p_related) as x(source text,external_id text) loop
  insert into public.admin_client_links(client_id,source,external_id,linked_by)
   values(target,rec.source,rec.external_id,p_actor) on conflict(source,external_id) do nothing;
 end loop;
 select external_id::uuid into primary_user from public.admin_client_links where client_id=target and source='auth_user' order by created_at,external_id limit 1;
 update public.admin_client_records set portal_user_id=coalesce(portal_user_id,primary_user) where id=target;
 return target;
end $$;
revoke all on function public.sh_admin_attach_client(uuid,uuid,text,text,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.sh_admin_attach_client(uuid,uuid,text,text,jsonb,jsonb) to service_role;

create or replace function public.sh_admin_unlink_client(p_actor uuid,p_client uuid,p_source text,p_external text)
returns void language plpgsql security invoker set search_path='' as $$
begin
 if not exists(select 1 from public.team_permissions where user_id=p_actor and role='ADMIN' and active is true) then raise exception 'Active administrator required';end if;
 delete from public.admin_client_links where client_id=p_client and source=p_source and external_id=p_external;
 if p_source='auth_user' then
  update public.admin_client_records set portal_user_id=(select external_id::uuid from public.admin_client_links where client_id=p_client and source='auth_user' order by created_at,external_id limit 1)
  where id=p_client and portal_user_id::text=p_external;
 end if;
end $$;
revoke all on function public.sh_admin_unlink_client(uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function public.sh_admin_unlink_client(uuid,uuid,text,text) to service_role;
commit;

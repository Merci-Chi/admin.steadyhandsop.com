-- Apply after admin-client-directory.sql. The login email and each provider's
-- contact data remain authoritative on their own records.
begin;
create table if not exists public.admin_client_emails (
  client_id uuid not null references public.admin_client_records(id) on delete cascade,
  email text not null check(email=lower(btrim(email)) and length(email) between 5 and 254 and email ~ '^[^@[:space:]]+@[^@[:space:]]+[.][^@[:space:]]+$'),
  added_by uuid not null, created_at timestamptz not null default now(),
  primary key(client_id,email)
);
alter table public.admin_client_emails enable row level security;
revoke all on public.admin_client_emails from public,anon,authenticated;
grant select on public.admin_client_emails to authenticated;
grant all on public.admin_client_emails to service_role;
drop policy if exists admin_client_emails_read on public.admin_client_emails;
create policy admin_client_emails_read on public.admin_client_emails for select to authenticated using (
  exists(select 1 from public.team_permissions where user_id=(select auth.uid()) and role='ADMIN' and active is true)
);
alter table public.admin_client_links add column if not exists is_primary boolean not null default false;
create unique index if not exists admin_client_square_primary on public.admin_client_links(client_id) where source='square_customer' and is_primary;

-- Pick the oldest linked Square customer when the first one is connected or the
-- previous primary is unlinked. No updates to Square, subscriptions or payments.
create or replace function public.sh_admin_square_primary() returns trigger
language plpgsql security invoker set search_path='' as $$
declare cid uuid:=coalesce(new.client_id,old.client_id);
begin
  perform 1 from public.admin_client_records where id=cid for update;
  if found and not exists(select from public.admin_client_links where client_id=cid and source='square_customer' and is_primary) then
    update public.admin_client_links set is_primary=true where source='square_customer' and client_id=cid and external_id=(
      select external_id from public.admin_client_links where source='square_customer' and client_id=cid order by created_at,external_id limit 1);
  end if;
  return null;
end $$;
revoke all on function public.sh_admin_square_primary() from public,anon,authenticated;
grant execute on function public.sh_admin_square_primary() to service_role;
drop trigger if exists sh_admin_square_primary_insert on public.admin_client_links;
create trigger sh_admin_square_primary_insert after insert on public.admin_client_links for each row when(new.source='square_customer') execute function public.sh_admin_square_primary();
drop trigger if exists sh_admin_square_primary_delete on public.admin_client_links;
create trigger sh_admin_square_primary_delete after delete on public.admin_client_links for each row when(old.source='square_customer') execute function public.sh_admin_square_primary();
with first_square as (
  select distinct on(client_id) client_id,external_id from public.admin_client_links where source='square_customer'
  order by client_id,is_primary desc,created_at,external_id
)
update public.admin_client_links l set is_primary=true from first_square f
 where l.client_id=f.client_id and l.external_id=f.external_id and l.source='square_customer' and not l.is_primary;

create or replace function public.sh_admin_client_contact(p_actor uuid,p_client uuid,p_action text,p_value text)
returns void language plpgsql security invoker set search_path='' as $$
declare addr text:=lower(btrim(p_value)); old_addr text;
begin
  if not exists(select from public.team_permissions where user_id=p_actor and role='ADMIN' and active is true) then raise exception 'Administrator required';end if;
  select nullif(lower(btrim(email)),'') into old_addr from public.admin_client_records where id=p_client for update;
  if not found then raise exception 'Client missing'; end if;
  if p_action='primary-square' then
    perform 1 from public.admin_client_links where client_id=p_client and source='square_customer' and external_id=p_value for update;
    if not found then raise exception 'Square customer missing';end if;
    update public.admin_client_links set is_primary=false where client_id=p_client and source='square_customer' and is_primary;
    update public.admin_client_links set is_primary=true where client_id=p_client and source='square_customer' and external_id=p_value;
    return;
  end if;
  if addr is null or length(addr)>254 or addr !~ '^[^@[:space:]]+@[^@[:space:]]+[.][^@[:space:]]+$' then raise exception 'Invalid email';end if;
  if p_action='add-email' then
    if old_addr is null then
      update public.admin_client_records set email=addr where id=p_client;
    elsif addr<>old_addr then
      insert into public.admin_client_emails(client_id,email,added_by) values(p_client,addr,p_actor) on conflict do nothing;
    end if;
  elsif p_action='primary-email' then
    if old_addr=addr then return;end if;
    delete from public.admin_client_emails where client_id=p_client and email=addr;
    if not found then raise exception 'Add the email before selecting it';end if;
    if old_addr is not null then
      insert into public.admin_client_emails(client_id,email,added_by) values(p_client,old_addr,p_actor) on conflict do nothing;
    end if;
    update public.admin_client_records set email=addr where id=p_client;
  elsif p_action='remove-email' then
    if old_addr=addr then
      if exists(select from public.admin_client_emails where client_id=p_client) then raise exception 'Choose a new primary first';end if;
      update public.admin_client_records set email=null where id=p_client;
    else
      delete from public.admin_client_emails where client_id=p_client and email=addr;
      if not found then raise exception 'Email missing';end if;
    end if;
  else raise exception 'Unknown operation'; end if;
end $$;
revoke all on function public.sh_admin_client_contact(uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function public.sh_admin_client_contact(uuid,uuid,text,text) to service_role;

-- Decisions are explicit. Risk scores never create entries. Keep tombstones
-- separate from auth.users so history and suppressions survive account deletion.
create table if not exists public.admin_directory_reviews (
 user_id uuid primary key, email text not null,
 disposition text not null check(disposition in ('spam','legitimate','disabled','deleted')),
 actor_id uuid not null, updated_at timestamptz not null default now()
);
create index if not exists admin_directory_reviews_email on public.admin_directory_reviews(email);
create table if not exists public.admin_directory_audit (
 id uuid primary key default gen_random_uuid(), created_at timestamptz not null default now(),
 actor_id uuid not null, action text not null, subject_ids uuid[] not null
);
create table if not exists public.admin_directory_previews (
 id uuid primary key default gen_random_uuid(), actor_id uuid not null,
 subjects jsonb not null, expires_at timestamptz not null default (now()+interval '5 minutes')
);
alter table public.admin_directory_reviews enable row level security;
alter table public.admin_directory_audit enable row level security;
alter table public.admin_directory_previews enable row level security;
revoke all on public.admin_directory_reviews,public.admin_directory_audit,public.admin_directory_previews from public,anon,authenticated;
grant all on public.admin_directory_reviews,public.admin_directory_previews to service_role;
grant select,insert on public.admin_directory_audit to service_role;

-- Only this service-only query reads Auth. The owner's verified account must also
-- be the existing vault owner. Unknown or missing protection data fails closed.
create or replace function public.sh_admin_directory_guard(p_actor uuid,p_ids uuid[] default null)
returns table(user_id uuid,reason text,owner_access boolean) language sql stable security definer set search_path='' as $$
with actor as (
 select a.id,exists(select 1 from public.admin_vault_owner o where o.user_id=a.id and lower(a.email)='kiara@steadyhandsop.com' and a.email_confirmed_at is not null) is_owner
 from auth.users a join public.team_permissions p on p.user_id=a.id
 where a.id=p_actor and p.active is true and p.role='ADMIN' and a.deleted_at is null
), candidates as materialized (
 select u.id,lower(btrim(u.email)) email,case
  when u.id=p_actor or lower(u.email) like '%@steadyhandsop.com' then 'Internal account'
  when u.email_confirmed_at is not null or u.phone_confirmed_at is not null then 'Confirmed account'
  when u.last_sign_in_at is not null or u.invited_at is not null or u.phone is not null or u.is_anonymous or u.email is null then 'Account activity or invitation'
  when u.created_at>now()-interval '7 days' then 'New account'
  when u.banned_until>now() then 'Existing access restriction'
  end reason
 from auth.users u where u.deleted_at is null and (p_ids is null or u.id=any(p_ids))
), protected_ids as (
 select user_id id from public.team_permissions union all select user_id from public.admin_vault_owner
 union all select user_id from public.callcenter_profiles where onboarding_completed or commission_acknowledged or referrals_acknowledged or last_call_at is not null or phone_verified_at is not null or assigned_state is not null or phone_approved_at is not null
 union all select external_id::uuid from public.admin_client_links where source='auth_user'
 union all select portal_user_id from public.admin_client_records
 union all select user_id from public.portal_profiles
 union all select user_id from public.portal_service_requests
 union all select user_id from public.portal_agreement_signatures
 union all select user_id from public.portal_project_agreements
 union all select user_id from public.portal_manual_payments
 union all select user_id from public.portal_memberships
 union all select user_id from public.portal_integration_acceptances
 union all select user_id from public.portal_preview_claims
 union all select user_id from public.portal_code_redemptions
 union all select user_id from public.portal_website_projects
 union all select user_id from public.portal_square_merchant_connections
 union all select user_id from public.client_portal_progress
 union all select user_id from public.sh_individual_agreement_actions
 union all select user_id from public.sh_employee_onboarding
 union all select user_id from public.sh_email_mail_access
 union all select user_id from public.sh_email_mailbox_permissions
 union all select user_id from public.resource_orders
 union all select user_id from public.resource_admins
 union all select user_id from public.resource_ownership
 union all select user_id from public.resource_documents
 union all select user_id from public.callcenter_commissions
 union all select user_id from public.callcenter_call_activity
 union all select user_id from public.callcenter_login_activity
 union all select user_id from public.callcenter_lead_assignments
 union all select user_id from public.outreach_associates
 union all select user_id from public.training_progress
 union all select userid from public.square
 union all select userid from public.agreements
 union all select userid from public.members
 union all select userid from public.requests
 union all select userid from public.activity
 union all select userid from public.sites
 union all select userid from public.crm where userid is not null
 union all select userid from public."callcenter-leads" where userid is not null
), protected_emails as (
 select email from public.admin_client_records
 union all select email from public.admin_client_emails
 union all select email from public.admin_square_customers
 union all select email from public.square
 union all select original->>'buyer_email_address' from public.payments
 union all select email from public.agreements
 union all select assigned_email from public.sh_individual_agreement_actions
 union all select email from public.sh_email_mailboxes
 union all select email from public.portal_email_connections
 union all select email from public.website_requests
 union all select email from public.contact_requests
 union all select email from public.preview_requests
 union all select customer_email from public.sh_consultation_bookings
 union all select customer_email from public.sh_portal_invitations
 union all select customer_email from public.sh_sales_opportunities
 union all select email from public.crm where nullif(email,'') is not null
 union all select email from public."callcenter-leads" where nullif(email,'') is not null
)
select c.id,coalesce(c.reason,case
  when c.id in(select id from protected_ids) then 'Linked account or business history'
  when c.email in(select lower(btrim(email)) from protected_emails) then 'Email in customer, sales or payment records'
  end),a.is_owner from candidates c cross join actor a;
$$;
revoke all on function public.sh_admin_directory_guard(uuid,uuid[]) from public,anon,authenticated;
grant execute on function public.sh_admin_directory_guard(uuid,uuid[]) to service_role;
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
  if not exists(select from public.admin_client_links where source=rec.source and external_id=rec.external_id and client_id=target) then raise exception 'Related identity already linked'; end if;
 end loop;
 select external_id::uuid into primary_user from public.admin_client_links where client_id=target and source='auth_user' order by created_at,external_id limit 1;
 update public.admin_client_records set portal_user_id=coalesce(portal_user_id,primary_user) where id=target;
 return target;
end $$;
revoke all on function public.sh_admin_attach_client(uuid,uuid,text,text,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.sh_admin_attach_client(uuid,uuid,text,text,jsonb,jsonb) to service_role;

-- Return addresses only through explicit profile links. Source rows are
-- read-only here. Removing a link removes its contribution immediately.
create or replace function public.sh_admin_link_addresses(p_actor uuid,p_client uuid default null)
returns table(client_id uuid,source text,external_id text,email text)
language sql stable security definer set search_path='' as $$
 with links as materialized (
   select l.client_id,l.source,l.external_id from public.admin_client_links l
   where (p_client is null or l.client_id=p_client)
   and exists(select from public.team_permissions where user_id=p_actor and role='ADMIN' and active is true)
 )
 select l.*,u.email::text from links l join auth.users u on u.id=case when l.source='auth_user' then l.external_id::uuid end where l.source='auth_user' and u.deleted_at is null
 union all select l.*,c.email from links l join public.crm c on c.id=case when l.source='crm' then l.external_id::uuid end where l.source='crm'
 union all select l.*,s.email from links l join public.admin_square_customers s on s.customer_id=l.external_id where l.source='square_customer'
 union all select l.*,s.email from links l join public.square s on s.customerid=l.external_id where l.source='square_customer' and not exists(select from public.admin_square_customers cache where cache.customer_id=l.external_id)
 union all select l.*,s.email from links l join public.square s on s.id=case when l.source='square_record' then l.external_id::uuid end where l.source='square_record'
$$;
revoke all on function public.sh_admin_link_addresses(uuid,uuid) from public,anon,authenticated;
grant execute on function public.sh_admin_link_addresses(uuid,uuid) to service_role;
commit;

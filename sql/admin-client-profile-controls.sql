begin;
alter table public.admin_client_records add column if not exists deleted_at timestamptz, add column if not exists deleted_by uuid;
revoke delete on public.admin_client_records from public,anon,authenticated;
drop policy if exists admin_client_active_only on public.admin_client_records;
create policy admin_client_active_only on public.admin_client_records as restrictive for all to authenticated using(deleted_at is null) with check(deleted_at is null);
create or replace function public.sh_admin_client_deletion_guard() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
 if current_user not in ('service_role','postgres','supabase_admin') then
   if TG_OP='DELETE' then raise exception 'Use password-protected client Trash'; end if;
   if TG_OP='INSERT' then
     if new.deleted_at is not null or new.deleted_by is not null then raise exception 'Protected client deletion fields'; end if;
   elsif old.deleted_at is distinct from new.deleted_at or old.deleted_by is distinct from new.deleted_by then
     raise exception 'Protected client deletion fields';
   end if;
 end if;
 if TG_OP='DELETE' then return old; end if;
 return new;
end $$;
drop trigger if exists sh_admin_client_deletion_guard on public.admin_client_records;
create trigger sh_admin_client_deletion_guard before insert or update or delete on public.admin_client_records for each row execute function public.sh_admin_client_deletion_guard();
create or replace function public.sh_admin_client_trash(p_actor uuid,p_client uuid,p_restore boolean)
returns integer language plpgsql security invoker set search_path='' as $$
declare changed integer;
begin
 if not exists(select 1 from public.admin_vault_owner where singleton is true and user_id=p_actor) or not exists(select 1 from public.team_permissions where user_id=p_actor and active is true and upper(role)='ADMIN') then raise exception 'Owner access required'; end if;
 if p_restore then
  update public.admin_client_records set deleted_at=null,deleted_by=null where id=p_client and deleted_at is not null;
 else
  update public.admin_client_records set deleted_at=pg_catalog.now(),deleted_by=p_actor where id=p_client and deleted_at is null;
 end if;
 get diagnostics changed=row_count;
 if changed<>1 then raise exception 'Client state changed';end if;
 return changed;
end $$;
revoke all on function public.sh_admin_client_trash(uuid,uuid,boolean) from public,anon,authenticated;
grant execute on function public.sh_admin_client_trash(uuid,uuid,boolean) to service_role;
create table if not exists public.admin_client_phones(
 id uuid primary key default gen_random_uuid(), client_id uuid not null references public.admin_client_records(id) on delete cascade,
 phone text not null check(phone ~ '^[+0-9(). -]+$' and length(regexp_replace(phone,'[^0-9]','','g')) between 7 and 15),
 label text not null default '' check(length(label)<=80),created_at timestamptz not null default now(),unique(client_id,phone)
);
alter table public.admin_client_phones enable row level security;
revoke all on public.admin_client_phones from public,anon,authenticated;
grant select,insert,update,delete on public.admin_client_phones to authenticated;
grant all on public.admin_client_phones to service_role;
drop policy if exists admin_client_phones_admin on public.admin_client_phones;
create policy admin_client_phones_admin on public.admin_client_phones for all to authenticated
using(exists(select 1 from public.team_permissions where user_id=(select auth.uid()) and active is true and upper(role)='ADMIN') and exists(select 1 from public.admin_client_records where id=client_id and deleted_at is null))
with check(exists(select 1 from public.team_permissions where user_id=(select auth.uid()) and active is true and upper(role)='ADMIN') and exists(select 1 from public.admin_client_records where id=client_id and deleted_at is null));
create or replace function public.sh_admin_client_active_link() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
 if new.client_id is null then return new; end if;
 if TG_OP='UPDATE' then if old.client_id is not distinct from new.client_id then return new;end if;end if;
 perform 1 from public.admin_client_records where id=new.client_id and deleted_at is null for share;
 if not found then raise exception 'Client missing or archived';end if;
 return new;
end $$;
drop trigger if exists sh_admin_client_active_link on public.admin_client_links;
create trigger sh_admin_client_active_link before insert or update of client_id on public.admin_client_links for each row execute function public.sh_admin_client_active_link();
drop trigger if exists sh_admin_client_active_link on public.admin_client_record_links;
create trigger sh_admin_client_active_link before insert or update of client_id on public.admin_client_record_links for each row execute function public.sh_admin_client_active_link();
drop trigger if exists sh_admin_client_active_link on public.admin_client_websites;
create trigger sh_admin_client_active_link before insert or update of client_id on public.admin_client_websites for each row execute function public.sh_admin_client_active_link();
drop trigger if exists sh_admin_client_active_link on public.admin_client_emails;
create trigger sh_admin_client_active_link before insert or update of client_id on public.admin_client_emails for each row execute function public.sh_admin_client_active_link();
drop trigger if exists sh_admin_client_active_link on public.admin_provider_links;
create trigger sh_admin_client_active_link before insert or update of client_id on public.admin_provider_links for each row execute function public.sh_admin_client_active_link();
drop trigger if exists sh_admin_client_active_link on public.admin_client_phones;
create trigger sh_admin_client_active_link before insert or update of client_id on public.admin_client_phones for each row execute function public.sh_admin_client_active_link();

create or replace function public.sh_admin_client_edit_email(p_actor uuid,p_client uuid,p_old text,p_new text)
returns void language plpgsql security invoker set search_path='' as $$
declare primary_email text; old_email text:=lower(btrim(p_old)); new_email text:=lower(btrim(p_new));
begin
 if not exists(select 1 from public.team_permissions where user_id=p_actor and active is true and upper(role)='ADMIN') then raise exception 'Administrator required';end if;
 select lower(btrim(email)) into primary_email from public.admin_client_records where id=p_client and deleted_at is null for update;
 if not found then raise exception 'Client missing';end if;
 if new_email is null or length(new_email)>254 or new_email !~ '^[^@[:space:]]+@[^@[:space:]]+[.][^@[:space:]]+$' then raise exception 'Invalid email';end if;
 if old_email=new_email then return;end if;
 if new_email=primary_email or exists(select 1 from public.admin_client_emails where client_id=p_client and email=new_email) then raise exception 'Email already saved';end if;
 if primary_email=old_email then
  update public.admin_client_records set email=new_email where id=p_client;
 else
  update public.admin_client_emails set email=new_email where client_id=p_client and email=old_email;
  if not found then raise exception 'Saved email missing';end if;
 end if;
end $$;
revoke all on function public.sh_admin_client_edit_email(uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function public.sh_admin_client_edit_email(uuid,uuid,text,text) to service_role;
create or replace function public.sh_admin_client_contact(p_actor uuid,p_client uuid,p_action text,p_value text)
returns void language plpgsql security invoker set search_path='' as $$
declare addr text:=lower(btrim(p_value)); old_addr text;
begin
  if not exists(select from public.team_permissions where user_id=p_actor and role='ADMIN' and active is true) then raise exception 'Administrator required';end if;
  select nullif(lower(btrim(email)),'') into old_addr from public.admin_client_records where id=p_client and deleted_at is null for update;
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
  if not exists(select 1 from public.admin_client_records where id=existing and deleted_at is null) then raise exception 'Restore the archived client before linking'; end if;
  return existing;
 end if;
 if target is null then
  if coalesce(nullif(trim(p_fields->>'company_name'),''),nullif(trim(p_fields->>'contact_name'),''),nullif(trim(p_fields->>'email'),'')) is null then raise exception 'Name, business or email required';end if;
  insert into public.admin_client_records(company_name,contact_name,email,phone,site_url,site_status,hosting_plan,billing_status)
   values(coalesce(left(trim(p_fields->>'company_name'),200),''),nullif(left(p_fields->>'contact_name',200),''),nullif(left(p_fields->>'email',254),''),nullif(left(p_fields->>'phone',80),''),nullif(left(p_fields->>'site_url',500),''),'onboarding','none','unknown') returning id into target;
 else
  perform 1 from public.admin_client_records where id=target and deleted_at is null for update;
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

commit;

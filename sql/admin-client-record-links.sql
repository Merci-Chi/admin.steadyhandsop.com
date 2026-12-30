-- Explicit administrative links; never infer identity from names or email.
create table public.admin_client_record_links (
 record_type text not null, record_id text not null check(length(record_id) between 1 and 200),
 client_id uuid not null references public.admin_client_records(id) on delete cascade,
 linked_at timestamptz not null default now(), linked_by uuid not null,
 primary key(record_type,record_id)
);
create index admin_client_record_links_client_idx on public.admin_client_record_links(client_id);
create table public.admin_agreement_trash (
 record_type text not null check(record_type in ('agreements','portal_agreement_signatures','portal_project_agreements')),
 record_id uuid not null, deleted_at timestamptz not null default now(), deleted_by uuid not null,
 restored_at timestamptz, restored_by uuid,
 primary key(record_type,record_id)
);
alter table public.admin_client_record_links enable row level security;
alter table public.admin_agreement_trash enable row level security;
revoke all on public.admin_client_record_links, public.admin_agreement_trash from public,anon,authenticated;
grant select on public.admin_client_record_links, public.admin_agreement_trash to authenticated;
grant all on public.admin_client_record_links, public.admin_agreement_trash to service_role;
create policy admin_record_links_read on public.admin_client_record_links for select to authenticated using (exists(select 1 from public.team_permissions p where p.user_id=(select auth.uid()) and p.active is true and upper(p.role)='ADMIN'));
create policy admin_agreement_trash_read on public.admin_agreement_trash for select to authenticated using (exists(select 1 from public.team_permissions p where p.user_id=(select auth.uid()) and p.active is true and upper(p.role)='ADMIN'));
create policy admin_read_portal_signatures on public.portal_agreement_signatures for select to authenticated using (exists(select 1 from public.team_permissions p where p.user_id=(select auth.uid()) and p.active is true and upper(p.role)='ADMIN'));
create policy admin_read_project_signatures on public.portal_project_agreements for select to authenticated using (exists(select 1 from public.team_permissions p where p.user_id=(select auth.uid()) and p.active is true and upper(p.role)='ADMIN'));
create policy admin_read_portal_profiles on public.portal_profiles for select to authenticated using (exists(select 1 from public.team_permissions p where p.user_id=(select auth.uid()) and p.active is true and upper(p.role)='ADMIN'));

create or replace function public.sh_admin_record_context(p_actor uuid,p_type text,p_id text)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare r jsonb; sq jsonb; refs text[] := '{}'; ids uuid[]; explicit_id uuid; direct_id uuid; u text; cr text; customer text; title text; trash boolean := false; related jsonb := '[]';
begin
 if not exists(select 1 from public.team_permissions where user_id=p_actor and active is true and upper(role)='ADMIN') then raise exception 'Administrator access required'; end if;
 if p_id is null or length(p_id) not between 1 and 200 then raise exception 'Invalid record ID'; end if;
 if p_type='subscription' then
  select to_jsonb(s) into r from public.square s where subscriptionid=p_id order by updated desc nulls last,created desc nulls last limit 1;
  select coalesce(jsonb_agg(to_jsonb(s)),'[]') into related from public.square s where subscriptionid=p_id;
 elsif p_type='square_customer' then
  select to_jsonb(s) into r from public.admin_square_customers s where customer_id=p_id;
  select coalesce(jsonb_agg(to_jsonb(s)),'[]') into related from public.square s where customerid=p_id;
  if r is null then select value into r from jsonb_array_elements(related) limit 1; end if;
  if r is null and exists(select 1 from public.payments where customerid=p_id) then r=jsonb_build_object('customerid',p_id); end if;
  refs=array_append(refs,'square_customer:'||p_id);
 elsif p_type in ('agreements','portal_agreement_signatures','portal_project_agreements','payments','portal_manual_payments','square','resource_orders','crm','requests','website_requests','portal_service_requests','preview_developer_requests','preview_requests','development_requests','sh_email_support_tickets','sh_consultation_bookings','outreach_tasks','callcenter_scheduled_calls','sh_pipeline_records','portal_website_projects','contact_requests','sh_email_jobs','admin_client_websites','callcenter_commissions') then
  if p_type='development_requests' then
   if p_id !~ '^[0-9]{1,18}$' then raise exception 'Invalid record ID'; end if;
   execute format('select to_jsonb(t) from public.%I t where id=$1::bigint',p_type) into r using p_id;
  else
   if p_id !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then raise exception 'Invalid record ID'; end if;
   execute format('select to_jsonb(t) from public.%I t where id=$1::uuid',p_type) into r using p_id;
  end if;
 else raise exception 'Unsupported record type'; end if;
 if r is null then raise exception 'Record not found'; end if;
 if p_type in ('portal_agreement_signatures','portal_project_agreements','portal_manual_payments','portal_service_requests','portal_website_projects','resource_orders') then u=r->>'user_id';
 elsif p_type in ('agreements','crm','square','requests') then u=r->>'userid';
 elsif p_type='sh_email_support_tickets' then u=r->>'reporter_user_id';
 end if;
 cr=case when p_type='crm' then p_id else coalesce(r->>'crmid',r->>'crm_id',r->>'lead_id') end;
 customer=r->>'customerid';
 if u is not null then refs=array_append(refs,'auth_user:'||u); end if;
 if cr is not null then refs=array_append(refs,'crm:'||cr); end if;
 if customer is not null then refs=array_append(refs,'square_customer:'||customer); end if;
 if p_type='admin_client_websites' then direct_id=(r->>'client_id')::uuid; end if;
 if p_type='square' then refs=array_append(refs,'square_record:'||p_id); end if;
 if p_type='payments' and r->>'squareid' is not null then refs=array_append(refs,'square_record:'||(r->>'squareid')); end if;
 if p_type in ('payments','agreements','portal_agreement_signatures','portal_project_agreements','portal_website_projects','resource_orders') then
  select coalesce(jsonb_agg(to_jsonb(s)),'[]') into related from public.square s
   where (p_type='payments' and s.id::text=r->>'squareid')
      or (p_type='agreements' and s.agreementid::text=p_id)
      or (p_type='portal_agreement_signatures' and s.portal_agreement_signature_id::text=p_id)
      or (p_type='portal_project_agreements' and s.portal_agreement_id::text=p_id)
      or (p_type='portal_website_projects' and s.portal_project_id::text=p_id)
      or (p_type='resource_orders' and nullif(r->>'square_order_id','')=s.original->>'orderid');
 end if;
 for sq in select value from jsonb_array_elements(related) loop
  refs=refs||array['auth_user:'||(sq->>'userid'),'crm:'||(sq->>'crmid'),'square_customer:'||(sq->>'customerid'),'square_record:'||(sq->>'id')];
 end loop;
 select client_id into explicit_id from public.admin_client_record_links where record_type=p_type and record_id=p_id;
 select coalesce(array_agg(distinct cid),'{}') into ids from (
  select l.client_id cid from public.admin_client_links l where l.source||':'||l.external_id=any(refs)
  union select c.id from public.admin_client_records c where 'auth_user:'||c.portal_user_id::text=any(refs)
  union select explicit_id where explicit_id is not null
  union select direct_id where direct_id is not null
  union select l.client_id from public.admin_client_record_links l where (l.record_type='crm' and 'crm:'||l.record_id=any(refs)) or (l.record_type='square' and 'square_record:'||l.record_id=any(refs)) or (l.record_type='square_customer' and 'square_customer:'||l.record_id=any(refs))
 ) q;
 if p_type in ('agreements','portal_agreement_signatures','portal_project_agreements') then
  select exists(select 1 from public.admin_agreement_trash where record_type=p_type and record_id=p_id::uuid and restored_at is null) into trash;
 end if;
 title=coalesce(nullif(r->>'agreement_title',''),nullif(r->>'title',''),nullif(r->>'subject',''),nullif(r->>'company_name',''),nullif(r->>'company',''),nullif(r->>'business_name',''),nullif(r->>'display_name',''),nullif(r->>'name',''),nullif(r->>'domain_name',''),nullif(r->>'reference',''),nullif(r->>'customer_name',''),nullif(r->>'plan',''),replace(p_type,'_',' ')||' · '||left(p_id,12));
 return jsonb_build_object('type',p_type,'id',p_id,'title',title,'client_ids',to_jsonb(ids),'explicit_client_id',explicit_id,'trashed',trash);
end; $$;
revoke all on function public.sh_admin_record_context(uuid,text,text) from public,anon,authenticated;
grant execute on function public.sh_admin_record_context(uuid,text,text) to service_role;

create or replace function public.sh_admin_set_record_link(p_actor uuid,p_type text,p_id text,p_client uuid,p_unlink boolean default false)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare ctx jsonb;
begin
 perform pg_advisory_xact_lock(hashtextextended(p_type||':'||p_id,0));
 ctx=public.sh_admin_record_context(p_actor,p_type,p_id);
 if p_unlink then
  delete from public.admin_client_record_links where record_type=p_type and record_id=p_id and client_id=p_client;
  if not found then raise exception 'No manually linked record found'; end if;
 else
  if (ctx->>'trashed')::boolean then raise exception 'Restore this agreement before linking it'; end if;
  if not exists(select 1 from public.admin_client_records where id=p_client) then raise exception 'Client not found'; end if;
  if exists(select 1 from jsonb_array_elements_text(ctx->'client_ids') v where v<>p_client::text) then raise exception 'Existing verified links conflict. Review the current client before changing this record.'; end if;
  insert into public.admin_client_record_links(record_type,record_id,client_id,linked_by)
   values(p_type,p_id,p_client,p_actor) on conflict(record_type,record_id) do nothing;
 end if;
 return public.sh_admin_record_context(p_actor,p_type,p_id);
end; $$;
revoke all on function public.sh_admin_set_record_link(uuid,text,text,uuid,boolean) from public,anon,authenticated;
grant execute on function public.sh_admin_set_record_link(uuid,text,text,uuid,boolean) to service_role;

create or replace function public.sh_admin_agreement_trash(p_actor uuid,p_records jsonb,p_restore boolean)
returns integer language plpgsql security invoker set search_path='' as $$
declare item jsonb; t text; rid uuid; n integer:=0; present boolean; ctx jsonb;
begin
 if not exists(select 1 from public.admin_vault_owner where singleton is true and user_id=p_actor) or not exists(select 1 from public.team_permissions where user_id=p_actor and active is true and upper(role)='ADMIN') then raise exception 'Owner access required'; end if;
 if jsonb_typeof(p_records)<>'array' or jsonb_array_length(p_records) not between 1 and 100 then raise exception 'Select 1 to 100 agreements'; end if;
 for item in select value from jsonb_array_elements(p_records) order by value->>'type',value->>'id' loop
  t=item->>'type'; rid=(item->>'id')::uuid;
  if t not in ('agreements','portal_agreement_signatures','portal_project_agreements') or t is null or rid is null then raise exception 'Invalid agreement'; end if;
  perform pg_advisory_xact_lock(hashtextextended(t||':'||rid::text,0));
  ctx=public.sh_admin_record_context(p_actor,t,rid::text);
  present=(ctx->>'trashed')::boolean;
  if present<>p_restore then raise exception 'Agreement state changed. Refresh the library.'; end if;
  if p_restore then
   update public.admin_agreement_trash set restored_at=now(),restored_by=p_actor where record_type=t and record_id=rid and restored_at is null;
  else
   insert into public.admin_agreement_trash(record_type,record_id,deleted_by) values(t,rid,p_actor)
    on conflict(record_type,record_id) do update set deleted_at=now(),deleted_by=p_actor,restored_at=null,restored_by=null;
  end if;
  n=n+1;
 end loop;
 return n;
end; $$;
revoke all on function public.sh_admin_agreement_trash(uuid,jsonb,boolean) from public,anon,authenticated;
grant execute on function public.sh_admin_agreement_trash(uuid,jsonb,boolean) to service_role;

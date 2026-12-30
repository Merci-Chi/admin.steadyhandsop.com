-- Recoverable admin-only pipeline archive; does not delete CRM or outreach history.
create table if not exists public.admin_pipeline_trash (
 pipeline_id uuid primary key references public.sh_pipeline_records(id) on delete cascade,
 deleted_at timestamptz not null default now(), deleted_by uuid not null,
 restored_at timestamptz, restored_by uuid
);
alter table public.admin_pipeline_trash enable row level security;
revoke all on public.admin_pipeline_trash from public,anon,authenticated;
grant select on public.admin_pipeline_trash to authenticated;
grant all on public.admin_pipeline_trash to service_role;
drop policy if exists admin_pipeline_trash_read on public.admin_pipeline_trash;
create policy admin_pipeline_trash_read on public.admin_pipeline_trash for select to authenticated
 using (exists(select 1 from public.team_permissions where user_id=(select auth.uid()) and active and role='ADMIN'));

-- Pipeline context uses exact CRM and existing verified links. No name/email matching.
create or replace function public.sh_admin_pipeline_context(p_actor uuid,p_id uuid)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare ctx jsonb; lead_ctx jsonb; lead_id text; ids jsonb;
begin
 ctx=public.sh_admin_record_context(p_actor,'sh_pipeline_records',p_id::text);
 select c.id::text into lead_id from public.sh_pipeline_records p join public.crm c on c.id::text=p.crm_id where p.id=p_id;
 if lead_id is not null then
  lead_ctx=public.sh_admin_record_context(p_actor,'crm',lead_id);
 end if;
 select coalesce(jsonb_agg(distinct value order by value),'[]'::jsonb) into ids
 from jsonb_array_elements_text(coalesce(ctx->'client_ids','[]')||coalesce(lead_ctx->'client_ids','[]'));
 return ctx||jsonb_build_object('client_ids',ids,'lead_id',lead_id,'trashed',
   exists(select 1 from public.admin_pipeline_trash t where t.pipeline_id=p_id and t.restored_at is null));
end; $$;
revoke all on function public.sh_admin_pipeline_context(uuid,uuid) from public,anon,authenticated;
grant execute on function public.sh_admin_pipeline_context(uuid,uuid) to service_role;

-- Bounded deterministic RPC pages. Optional client scope never returns ambiguous associations.
create or replace function public.sh_admin_pipeline_page(p_actor uuid,p_client uuid,p_after uuid,p_limit integer)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare r record; ctx jsonb; out_rows jsonb:='[]'; after_id uuid; n integer:=0;
begin
 if not exists(select 1 from public.team_permissions where user_id=p_actor and active and role='ADMIN') then raise exception 'Administrator access required'; end if;
 if p_limit is null or p_limit not between 1 and 200 then raise exception 'Invalid page size'; end if;
 for r in
  select p.*,c.id lead_id,c.company lead_company,c.name lead_name,c.email lead_email,c.phone lead_phone,
    c.stage lead_stage,c.outcome lead_outcome,c.do_not_call,c.admin_archived,c.assigned_user_id lead_owner,
    exists(select 1 from crm_dnc_private.suppressed_phones d where d.phone in (crm_dnc_private.normalize_phone(c.phone),crm_dnc_private.normalize_phone(c.altphone),crm_dnc_private.normalize_phone(p.phone))) registry_suppressed,
    coalesce(nullif(cp.display_name,''),nullif(cp.email,'')) owner_name,
    case when p.salesperson_user_id is null then 'unassigned'
         when t.role='SALES' and t.active and t.listed and cp.disabled_at is null then 'active'
         when t.role='SALES' then 'inactive' when t.role='ADMIN' then 'admin' else 'other' end owner_kind
   from public.sh_pipeline_records p
   left join public.crm c on c.id=case when p.crm_id ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then p.crm_id::uuid end
   left join public.team_permissions t on t.user_id=p.salesperson_user_id
   left join public.callcenter_profiles cp on cp.user_id=p.salesperson_user_id
   where p_after is null or p.id>p_after
   order by p.id limit p_limit
 loop
  ctx=public.sh_admin_pipeline_context(p_actor,r.id);
  after_id=r.id; n=n+1;
  if p_client is null or (jsonb_array_length(ctx->'client_ids')=1 and ctx->'client_ids' ? p_client::text) then
   out_rows=out_rows||jsonb_build_array(to_jsonb(r)||jsonb_build_object('context',ctx));
  end if;
 end loop;
 return jsonb_build_object('items',out_rows,'next',case when n=p_limit then after_id else null end);
end; $$;
revoke all on function public.sh_admin_pipeline_page(uuid,uuid,uuid,integer) from public,anon,authenticated;
grant execute on function public.sh_admin_pipeline_page(uuid,uuid,uuid,integer) to service_role;

-- Atomic bulk linking: attach the actual CRM identity, so all records using the lead
-- inherit the client. Reject any disagreement, archived source or missing lead.
create or replace function public.sh_admin_pipeline_link(p_actor uuid,p_ids uuid[],p_client uuid)
returns uuid language plpgsql security invoker set search_path='' as $$
declare rid uuid; r record; ctx jsonb; target uuid:=p_client; current_id uuid;
begin
 if not exists(select 1 from public.team_permissions where user_id=p_actor and active and role='ADMIN') then raise exception 'Administrator access required'; end if;
 if coalesce(cardinality(p_ids),0) not between 1 and 100 or array_position(p_ids,null) is not null or cardinality(p_ids)<>(select count(distinct x) from unnest(p_ids) x) then raise exception 'Select 1–100 distinct records'; end if;
 if target is null and cardinality(p_ids)<>1 then raise exception 'Choose an existing client for bulk linking'; end if;
 -- Lock all affected identities in deterministic order, matching the existing identity linker.
 for r in select distinct p.crm_id from public.sh_pipeline_records p where p.id=any(p_ids) order by p.crm_id loop
  perform pg_advisory_xact_lock(hashtextextended('crm:'||r.crm_id,0));
 end loop;
 for rid in select x from unnest(p_ids) x order by x loop
  perform pg_advisory_xact_lock(hashtextextended('sh_pipeline_records:'||rid::text,0));
  select c.* into r from public.sh_pipeline_records p join public.crm c on c.id::text=p.crm_id where p.id=rid;
  if not found then raise exception 'Pipeline record is missing its CRM lead'; end if;
  ctx=public.sh_admin_pipeline_context(p_actor,rid);
  if (ctx->>'trashed')::boolean or r.admin_archived then raise exception 'Restore archived records before linking'; end if;
  if jsonb_array_length(ctx->'client_ids')>1 then raise exception 'Conflicting verified client links; review before linking'; end if;
  current_id=(ctx->'client_ids'->>0)::uuid;
  if current_id is not null and target is not null and current_id<>target then raise exception 'A selected record belongs to another client'; end if;
  if target is null and current_id is not null then raise exception 'This record already belongs to a client'; end if;
  target=public.sh_admin_attach_client(p_actor,target,'crm',r.id::text,
    jsonb_build_object('company_name',r.company,'contact_name',r.name,'email',r.email,'phone',r.phone,'site_url',coalesce(nullif(r.liveurl,''),r.website)),'[]'::jsonb);
  ctx=public.sh_admin_pipeline_context(p_actor,rid);
  if jsonb_array_length(ctx->'client_ids')<>1 or not (ctx->'client_ids' ? target::text) then raise exception 'Could not verify the completed client link'; end if;
 end loop;
 return target;
end; $$;
revoke all on function public.sh_admin_pipeline_link(uuid,uuid[],uuid) from public,anon,authenticated;
grant execute on function public.sh_admin_pipeline_link(uuid,uuid[],uuid) to service_role;

create or replace function public.sh_admin_pipeline_archive(p_actor uuid,p_ids uuid[],p_restore boolean)
returns integer language plpgsql security invoker set search_path='' as $$
declare rid uuid; active_trash boolean; n integer:=0;
begin
 if not exists(select 1 from public.team_permissions where user_id=p_actor and active and role='ADMIN') then raise exception 'Administrator access required'; end if;
 if coalesce(cardinality(p_ids),0) not between 1 and 100 or array_position(p_ids,null) is not null or cardinality(p_ids)<>(select count(distinct x) from unnest(p_ids) x) or p_restore is null then raise exception 'Select 1–100 distinct records'; end if;
 for rid in select x from unnest(p_ids) x order by x loop
  perform pg_advisory_xact_lock(hashtextextended('sh_pipeline_records:'||rid::text,0));
  if not exists(select 1 from public.sh_pipeline_records where id=rid) then raise exception 'Pipeline record no longer exists'; end if;
  select exists(select 1 from public.admin_pipeline_trash where pipeline_id=rid and restored_at is null) into active_trash;
  if active_trash<>p_restore then raise exception 'Trash state changed; refresh records'; end if;
  if p_restore then update public.admin_pipeline_trash set restored_at=now(),restored_by=p_actor where pipeline_id=rid;
  else insert into public.admin_pipeline_trash(pipeline_id,deleted_by) values(rid,p_actor)
    on conflict(pipeline_id) do update set deleted_at=now(),deleted_by=p_actor,restored_at=null,restored_by=null;
  end if;
  n=n+1;
 end loop;
 return n;
end; $$;
revoke all on function public.sh_admin_pipeline_archive(uuid,uuid[],boolean) from public,anon,authenticated;
grant execute on function public.sh_admin_pipeline_archive(uuid,uuid[],boolean) to service_role;

-- Use the signed-in admin's JWT and RLS rather than the service role for edits,
-- preserving the existing owner guard and stage audit triggers.
create or replace function public.sh_admin_pipeline_edit(p_id uuid,p_expected timestamptz,p_stage text,p_category text,p_follow timestamptz,p_notes text,p_owner uuid,p_assign boolean)
returns uuid language plpgsql security invoker set search_path='' as $$
declare r public.sh_pipeline_records%rowtype; l public.crm%rowtype; cid text; owner_label text;
begin
 if not exists(select 1 from public.team_permissions where user_id=(select auth.uid()) and active and role='ADMIN') then raise exception 'Administrator access required'; end if;
 select crm_id into cid from public.sh_pipeline_records where id=p_id;
 if not found then raise exception 'Record not found'; end if;
 select * into l from public.crm where id::text=cid for update;
 if not found then raise exception 'CRM lead not found'; end if;
 select * into r from public.sh_pipeline_records where id=p_id for update;
 if not found or r.crm_id<>cid or p_expected is null or r.updated_at<>p_expected then raise exception 'Record has changed; refresh before saving'; end if;
 if exists(select 1 from public.admin_pipeline_trash where pipeline_id=p_id and restored_at is null) then raise exception 'Restore the record before editing'; end if;
 if p_stage is null or p_stage not in ('called','follow_up','portal_link_sent','account_created','reviewing_site','ready_to_buy') then raise exception 'Invalid stage'; end if;
 if p_stage='follow_up' and (p_category is null or p_category not in ('Interested','Unsure','Needs More Info','Not Now','Budget Concerns')) then raise exception 'Select a follow-up category'; end if;
 if (l.do_not_call or l.admin_archived or lower(regexp_replace(coalesce(l.stage,''),'[^a-zA-Z]','','g')) in ('dnc','donotcall','donotcontact') or lower(regexp_replace(coalesce(l.outcome,''),'[^a-zA-Z]','','g')) in ('dnc','donotcall','donotcontact'))
  and (p_stage is distinct from r.stage or (p_stage='follow_up' and p_follow is distinct from r.follow_up_at) or p_assign) then raise exception 'This CRM lead is suppressed or archived; only notes may be edited'; end if;
 if p_assign then
  if p_owner is not null then
   select coalesce(nullif(cp.display_name,''),nullif(cp.email,''),'') into owner_label from public.team_permissions t
     left join public.callcenter_profiles cp on cp.user_id=t.user_id
     where t.user_id=p_owner and t.active and t.listed and t.role='SALES' and cp.disabled_at is null;
   if not found then raise exception 'Select an active sales associate'; end if;
  end if;
  update public.crm set assigned_user_id=p_owner,assigned=coalesce(owner_label,'') where id=l.id;
  if not found then raise exception 'Lead assignment was not confirmed'; end if;
 end if;
 update public.sh_pipeline_records set stage=p_stage,follow_up_category=case when p_stage='follow_up' then p_category else null end,
  follow_up_at=case when p_stage='follow_up' then p_follow else r.follow_up_at end,notes=left(coalesce(p_notes,''),10000),
  salesperson_user_id=case when p_assign then p_owner else r.salesperson_user_id end
 where id=p_id returning id into p_id;
 if p_id is null then raise exception 'Pipeline update not confirmed'; end if;
 return p_id;
end; $$;
revoke all on function public.sh_admin_pipeline_edit(uuid,timestamptz,text,text,timestamptz,text,uuid,boolean) from public,anon;
grant execute on function public.sh_admin_pipeline_edit(uuid,timestamptz,text,text,timestamptz,text,uuid,boolean) to authenticated;

-- Extend the shared resolver without altering other record types.
CREATE OR REPLACE FUNCTION public.sh_admin_record_context(p_actor uuid, p_type text, p_id text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare r jsonb; sq jsonb; refs text[] := '{}'; ids uuid[]; explicit_id uuid; direct_id uuid; u text; cr text; customer text; title text; trash boolean := false; related jsonb := '[]'; other jsonb; order_ref text; subscription_ref text;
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
 if p_type='sh_pipeline_records' and cr is not null then
  select c.userid::text into u from public.crm c where c.id::text=cr;
 end if;
 if u is not null then refs=array_append(refs,'auth_user:'||u); end if;
 if cr is not null then refs=array_append(refs,'crm:'||cr); end if;
 if customer is not null then refs=array_append(refs,'square_customer:'||customer); end if;
 if p_type='admin_client_websites' then direct_id=(r->>'client_id')::uuid; end if;
 if p_type='square' then refs=array_append(refs,'square_record:'||p_id); end if;
 if p_type='payments' and r->>'squareid' is not null then refs=array_append(refs,'square_record:'||(r->>'squareid')); end if;
 if p_type='payments' then order_ref=r->'original'->>'orderid';subscription_ref=r->'original'->>'subscription_id'; end if;
 if p_type='resource_orders' then order_ref=r->>'square_order_id'; end if;
 if p_type in ('payments','agreements','portal_agreement_signatures','portal_project_agreements','portal_website_projects','resource_orders','crm','sh_pipeline_records') then
  select coalesce(jsonb_agg(to_jsonb(s)),'[]') into related from public.square s
   where (p_type='payments' and (s.id::text=r->>'squareid' or nullif(order_ref,'')=s.original->>'orderid' or nullif(subscription_ref,'')=s.subscriptionid))
      or (p_type in ('crm','sh_pipeline_records') and cr is not null and s.crmid::text=cr)
      or (p_type='agreements' and s.agreementid::text=p_id)
      or (p_type='portal_agreement_signatures' and s.portal_agreement_signature_id::text=p_id)
      or (p_type='portal_project_agreements' and s.portal_agreement_id::text=p_id)
      or (p_type='portal_website_projects' and s.portal_project_id::text=p_id)
      or (p_type='resource_orders' and nullif(r->>'square_order_id','')=s.original->>'orderid');
 end if;
 for sq in select value from jsonb_array_elements(related) loop
  refs=refs||array['auth_user:'||(sq->>'userid'),'crm:'||(sq->>'crmid'),'square_customer:'||(sq->>'customerid'),'square_record:'||(sq->>'id'),'subscription:'||(sq->>'subscriptionid')];
 end loop;
 if p_type='payments' then
  for other in select to_jsonb(o) from public.resource_orders o where nullif(order_ref,'')=o.square_order_id or nullif(o.payment_ref,'') in (r->>'sourceid',r->'original'->>'id') loop
   refs=refs||array['auth_user:'||(other->>'user_id'),'resource_orders:'||(other->>'id')];
  end loop;
 elsif p_type='resource_orders' then
  for other in select to_jsonb(p) from public.payments p where nullif(order_ref,'')=p.original->>'orderid' or nullif(r->>'payment_ref','') in (p.sourceid,p.original->>'id') loop
   refs=refs||array['crm:'||(other->>'crmid'),'square_customer:'||(other->>'customerid'),'square_record:'||(other->>'squareid'),'payments:'||(other->>'id')];
  end loop;
 end if;
 if subscription_ref is not null then refs=array_append(refs,'subscription:'||subscription_ref); end if;
 select client_id into explicit_id from public.admin_client_record_links where record_type=p_type and record_id=p_id;
 select coalesce(array_agg(distinct cid),'{}') into ids from (
  select l.client_id cid from public.admin_client_links l where l.source||':'||l.external_id=any(refs)
  union select c.id from public.admin_client_records c where 'auth_user:'||c.portal_user_id::text=any(refs)
  union select explicit_id where explicit_id is not null
  union select direct_id where direct_id is not null
  union select l.client_id from public.admin_client_record_links l where (l.record_type='crm' and 'crm:'||l.record_id=any(refs)) or (l.record_type='square' and 'square_record:'||l.record_id=any(refs)) or (l.record_type='square_customer' and 'square_customer:'||l.record_id=any(refs)) or (l.record_type in ('subscription','resource_orders','payments') and l.record_type||':'||l.record_id=any(refs))
 ) q;
 if p_type='sh_pipeline_records' then
  select exists(select 1 from public.admin_pipeline_trash where pipeline_id=p_id::uuid and restored_at is null) into trash;
 elsif p_type='admin_client_websites' then trash=(r->>'deleted_at') is not null;
 elsif p_type in ('agreements','portal_agreement_signatures','portal_project_agreements') then
  select exists(select 1 from public.admin_agreement_trash where record_type=p_type and record_id=p_id::uuid and restored_at is null) into trash;
 end if;
 title=coalesce(nullif(r->>'agreement_title',''),nullif(r->>'title',''),nullif(r->>'subject',''),nullif(r->>'company_name',''),nullif(r->>'company',''),nullif(r->>'business_name',''),nullif(r->>'display_name',''),nullif(r->>'name',''),nullif(r->>'domain_name',''),nullif(r->>'reference',''),nullif(r->>'customer_name',''),nullif(r->>'plan',''),replace(p_type,'_',' ')||' · '||left(p_id,12));
 return jsonb_build_object('type',p_type,'id',p_id,'title',title,'client_ids',to_jsonb(ids),'explicit_client_id',explicit_id,'trashed',trash);
end; $function$

;
revoke all on function public.sh_admin_record_context(uuid,text,text) from public,anon,authenticated;
grant execute on function public.sh_admin_record_context(uuid,text,text) to service_role;

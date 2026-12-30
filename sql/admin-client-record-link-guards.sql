-- Keep agreement removal in the password-protected, reversible admin workflow.
-- The actual signed records may not be directly deleted through public API roles.
revoke delete on public.agreements,public.portal_agreement_signatures,public.portal_project_agreements from public,anon,authenticated;
create or replace function public.sh_admin_record_context(p_actor uuid,p_type text,p_id text)
returns jsonb language plpgsql security invoker set search_path='' as $$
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
 if u is not null then refs=array_append(refs,'auth_user:'||u); end if;
 if cr is not null then refs=array_append(refs,'crm:'||cr); end if;
 if customer is not null then refs=array_append(refs,'square_customer:'||customer); end if;
 if p_type='admin_client_websites' then direct_id=(r->>'client_id')::uuid; end if;
 if p_type='square' then refs=array_append(refs,'square_record:'||p_id); end if;
 if p_type='payments' and r->>'squareid' is not null then refs=array_append(refs,'square_record:'||(r->>'squareid')); end if;
 if p_type='payments' then order_ref=r->'original'->>'orderid';subscription_ref=r->'original'->>'subscription_id'; end if;
 if p_type='resource_orders' then order_ref=r->>'square_order_id'; end if;
 if p_type in ('payments','agreements','portal_agreement_signatures','portal_project_agreements','portal_website_projects','resource_orders') then
  select coalesce(jsonb_agg(to_jsonb(s)),'[]') into related from public.square s
   where (p_type='payments' and (s.id::text=r->>'squareid' or nullif(order_ref,'')=s.original->>'orderid' or nullif(subscription_ref,'')=s.subscriptionid))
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
 if p_type='admin_client_websites' then trash=(r->>'deleted_at') is not null;
 elsif p_type in ('agreements','portal_agreement_signatures','portal_project_agreements') then
  select exists(select 1 from public.admin_agreement_trash where record_type=p_type and record_id=p_id::uuid and restored_at is null) into trash;
 end if;
 title=coalesce(nullif(r->>'agreement_title',''),nullif(r->>'title',''),nullif(r->>'subject',''),nullif(r->>'company_name',''),nullif(r->>'company',''),nullif(r->>'business_name',''),nullif(r->>'display_name',''),nullif(r->>'name',''),nullif(r->>'domain_name',''),nullif(r->>'reference',''),nullif(r->>'customer_name',''),nullif(r->>'plan',''),replace(p_type,'_',' ')||' · '||left(p_id,12));
 return jsonb_build_object('type',p_type,'id',p_id,'title',title,'client_ids',to_jsonb(ids),'explicit_client_id',explicit_id,'trashed',trash);
end; $$;
revoke all on function public.sh_admin_record_context(uuid,text,text) from public,anon,authenticated;
grant execute on function public.sh_admin_record_context(uuid,text,text) to service_role;


-- Shared source records: preserve CRM, payment, referral and associate history.
alter table public.callcenter_commissions add column if not exists admin_deleted_at timestamptz,
 add column if not exists admin_deleted_by uuid, add column if not exists admin_updated_by uuid,
 add column if not exists admin_manual_payment_id uuid references public.portal_manual_payments(id) on delete set null,
 add column if not exists admin_payment_locked boolean not null default false;
alter table public.callcenter_referral_bonuses add column if not exists admin_deleted_at timestamptz,
 add column if not exists admin_deleted_by uuid, add column if not exists admin_updated_by uuid;
revoke insert,update,delete on public.callcenter_commissions,public.callcenter_referral_bonuses from public,anon,authenticated;
grant select on public.callcenter_commissions,public.callcenter_referral_bonuses to authenticated;
grant select,insert,update,delete on public.callcenter_commissions,public.callcenter_referral_bonuses to service_role;
create index if not exists admin_commissions_active_status on public.callcenter_commissions(status,id) where admin_deleted_at is null;
create index if not exists admin_referral_active_status on public.callcenter_referral_bonuses(status,id) where admin_deleted_at is null;

CREATE OR REPLACE FUNCTION public.sh_admin_record_context(p_actor uuid, p_type text, p_id text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare r jsonb; sq jsonb; refs text[] := '{}'; ids uuid[]; explicit_id uuid; direct_id uuid; u text; cr text; customer text; title text; trash boolean := false; related jsonb := '[]'; other jsonb; inherited uuid[]; order_ref text; subscription_ref text;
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
 if p_type='callcenter_commissions' then
  -- A commission's user_id is the associate, never a client identity.
  for other in select x from (values
    (case when cr is not null then public.sh_admin_record_context(p_actor,'crm',cr) end),
    (case when r->>'source_payment_id' is not null then public.sh_admin_record_context(p_actor,'payments',r->>'source_payment_id') end),
    (case when r->>'admin_manual_payment_id' is not null then public.sh_admin_record_context(p_actor,'portal_manual_payments',r->>'admin_manual_payment_id') end)
  ) as q(x) where x is not null loop
   select coalesce(array_agg(value::uuid),'{}') into inherited from jsonb_array_elements_text(other->'client_ids');
   ids=ids||inherited;
  end loop;
  select coalesce(array_agg(distinct x),'{}') into ids from unnest(ids) x;
  trash=(r->>'admin_deleted_at') is not null;
 elsif p_type='sh_pipeline_records' then
  select exists(select 1 from public.admin_pipeline_trash where pipeline_id=p_id::uuid and restored_at is null) into trash;
 elsif p_type='admin_client_websites' then trash=(r->>'deleted_at') is not null;
 elsif p_type in ('agreements','portal_agreement_signatures','portal_project_agreements') then
  select exists(select 1 from public.admin_agreement_trash where record_type=p_type and record_id=p_id::uuid and restored_at is null) into trash;
 end if;
 title=coalesce(nullif(r->>'agreement_title',''),nullif(r->>'title',''),nullif(r->>'subject',''),nullif(r->>'company_name',''),nullif(r->>'company',''),nullif(r->>'business_name',''),nullif(r->>'display_name',''),nullif(r->>'name',''),nullif(r->>'domain_name',''),nullif(r->>'reference',''),nullif(r->>'customer_name',''),nullif(r->>'client_name',''),nullif(r->>'plan',''),replace(p_type,'_',' ')||' · '||left(p_id,12));
 return jsonb_build_object('type',p_type,'id',p_id,'title',title,'client_ids',to_jsonb(ids),'explicit_client_id',explicit_id,'trashed',trash);
end; $function$

;
revoke all on function public.sh_admin_record_context(uuid,text,text) from public,anon,authenticated;
grant execute on function public.sh_admin_record_context(uuid,text,text) to service_role;


create or replace function public.sh_admin_deal_actor(p_actor uuid) returns void language plpgsql security invoker set search_path='' as $$
begin
 if not exists(select 1 from public.team_permissions where user_id=p_actor and role='ADMIN' and active) then raise exception 'Administrator access required';end if;
end;$$;
create or replace function public.sh_admin_deal_payment(p_actor uuid,p_type text,p_id uuid) returns jsonb language plpgsql security invoker set search_path='' as $$
declare r jsonb; ctx jsonb; paid boolean;
begin
 perform public.sh_admin_deal_actor(p_actor);
 if p_id is null then return null;end if;
 if p_type='payments' then
  select jsonb_build_object('id',p.id,'amount',p.amount,'currency',p.currency,'status',p.status,'date',coalesce(p.paid,p.created),'crm_id',p.crmid,'source',p.source) into r from public.payments p where p.id=p_id;
  paid=lower(coalesce(r->>'status','')) in ('paid','completed','complete','approved','success');
 elsif p_type='portal_manual_payments' then
  select jsonb_build_object('id',id,'amount',amount,'currency',currency,'status','Recorded','date',paid_at,'source','Manual payment') into r from public.portal_manual_payments where id=p_id;
  paid=r->>'date' is not null;
 else raise exception 'Unsupported payment source';end if;
 if r is null then raise exception 'Payment record unavailable';end if;
 ctx=public.sh_admin_record_context(p_actor,p_type,p_id::text);
 return r||jsonb_build_object('type',p_type,'paid',paid,'client_ids',ctx->'client_ids');
end;$$;

create or replace function public.sh_admin_deal_page(p_actor uuid,p_kind text,p_client uuid,p_after uuid,p_limit integer)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare r record; ctx jsonb; pay jsonb; rows jsonb:='[]'; n integer:=0; last_id uuid;
begin
 perform public.sh_admin_deal_actor(p_actor);
 if p_limit is null or p_limit not between 1 and 200 or p_kind not in ('deal','referral') then raise exception 'Invalid page';end if;
 if p_kind='deal' then
 for r in select c.*,coalesce(nullif(p.display_name,''),p.email) associate_name,
   case when t.role='SALES' and t.active and t.listed and p.disabled_at is null then 'active' when t.role='SALES' then 'inactive' else 'other' end associate_kind,
   l.company lead_company,l.name lead_name,l.email lead_email
   from public.callcenter_commissions c left join public.callcenter_profiles p on p.user_id=c.user_id
   left join public.team_permissions t on t.user_id=c.user_id left join public.crm l on l.id=c.crm_id
   where p_after is null or c.id>p_after order by c.id limit p_limit loop
  n=n+1;last_id=r.id;ctx=public.sh_admin_record_context(p_actor,'callcenter_commissions',r.id::text);
  if p_client is not null and (jsonb_array_length(ctx->'client_ids')<>1 or not(ctx->'client_ids' ? p_client::text)) then continue;end if;
  pay=case when r.admin_manual_payment_id is not null then public.sh_admin_deal_payment(p_actor,'portal_manual_payments',r.admin_manual_payment_id)
           when r.source_payment_id is not null then public.sh_admin_deal_payment(p_actor,'payments',r.source_payment_id) end;
  rows=rows||jsonb_build_array(to_jsonb(r)||jsonb_build_object('context',ctx,'payment',pay));
 end loop;
 else
 for r in select b.*,c.client_name,c.admin_deleted_at parent_deleted_at,c.crm_id,
   coalesce(nullif(p.display_name,''),p.email) associate_name,coalesce(nullif(q.display_name,''),q.email) referred_name,
   case when t.role='SALES' and t.active and t.listed and p.disabled_at is null then 'active' when t.role='SALES' then 'inactive' else 'other' end associate_kind
 from public.callcenter_referral_bonuses b join public.callcenter_commissions c on c.id=b.commission_id
 left join public.callcenter_profiles p on p.user_id=b.referrer_user_id left join public.callcenter_profiles q on q.user_id=b.referred_user_id
 left join public.team_permissions t on t.user_id=b.referrer_user_id
 where p_after is null or b.id>p_after order by b.id limit p_limit loop
  n=n+1;last_id=r.id;ctx=public.sh_admin_record_context(p_actor,'callcenter_commissions',r.commission_id::text);
  if p_client is not null and (jsonb_array_length(ctx->'client_ids')<>1 or not(ctx->'client_ids' ? p_client::text)) then continue;end if;
  rows=rows||jsonb_build_array(to_jsonb(r)||jsonb_build_object('context',ctx));
 end loop;
 end if;
 return jsonb_build_object('items',rows,'next',case when n=p_limit then last_id else null end);
end;$$;

-- Only candidates with exact existing identity links are selectable. No matching by business name.
create or replace function public.sh_admin_deal_options(p_actor uuid,p_client uuid) returns jsonb language plpgsql security invoker set search_path='' as $$
declare r record; ctx jsonb; leads jsonb:='[]'; payments jsonb:='[]'; pay jsonb;
begin
 perform public.sh_admin_deal_actor(p_actor);
 if not exists(select 1 from public.admin_client_records where id=p_client and deleted_at is null) then raise exception 'Client unavailable';end if;
 for r in select c.id,c.company,c.name,c.email from public.crm c where
   c.id::text in (select l.external_id from public.admin_client_links l where client_id=p_client and source='crm'
    union select l.record_id from public.admin_client_record_links l where client_id=p_client and record_type='crm'
    union select s.crmid::text from public.square s where s.crmid is not null and exists(select 1 from public.admin_client_links l where l.client_id=p_client and ((l.source='square_customer' and l.external_id=s.customerid) or (l.source='square_record' and l.external_id=s.id::text) or (l.source='auth_user' and l.external_id=s.userid::text))))
   or c.userid::text in (select portal_user_id::text from public.admin_client_records where id=p_client union select external_id from public.admin_client_links where client_id=p_client and source='auth_user')
 order by c.id loop
  ctx=public.sh_admin_record_context(p_actor,'crm',r.id::text);
  if ctx->'client_ids'=jsonb_build_array(p_client::text) then leads=leads||jsonb_build_array(to_jsonb(r));end if;
 end loop;
 for r in select 'payments' type,id from public.payments where lower(coalesce(status,'')) in ('paid','completed','complete','approved','success') and upper(currency)='USD'
 union all select 'portal_manual_payments',id from public.portal_manual_payments where paid_at is not null and upper(currency)='USD' loop
  pay=public.sh_admin_deal_payment(p_actor,r.type,r.id);
  if pay->'client_ids'=jsonb_build_array(p_client::text) then payments=payments||jsonb_build_array(pay);end if;
 end loop;
 return jsonb_build_object('leads',leads,'payments',payments);
end;$$;

create or replace function public.sh_admin_deal_link(p_actor uuid,p_ids uuid[],p_client uuid) returns integer language plpgsql security invoker set search_path='' as $$
declare rid uuid; ctx jsonb;
begin
 perform public.sh_admin_deal_actor(p_actor);
 if coalesce(cardinality(p_ids),0) not between 1 and 100 or array_position(p_ids,null) is not null or cardinality(p_ids)<>(select count(distinct x) from unnest(p_ids) x) then raise exception 'Select 1–100 distinct records';end if;
 if not exists(select 1 from public.admin_client_records where id=p_client and deleted_at is null) then raise exception 'Client unavailable';end if;
 for rid in select x from unnest(p_ids) x order by x loop
  perform pg_advisory_xact_lock(hashtextextended('callcenter_commissions:'||rid::text,0));
  ctx=public.sh_admin_record_context(p_actor,'callcenter_commissions',rid::text);
  if (ctx->>'trashed')::boolean then raise exception 'Restore the record before linking';end if;
  if exists(select 1 from jsonb_array_elements_text(ctx->'client_ids') x where x<>p_client::text) then raise exception 'Conflicting verified client links';end if;
  perform public.sh_admin_set_record_link(p_actor,'callcenter_commissions',rid::text,p_client,false);
 end loop;
 return cardinality(p_ids);
end;$$;

create or replace function public.sh_admin_deal_save(p_actor uuid,p_id uuid,p_expected timestamptz,p_client uuid,p_associate uuid,p_crm uuid,p_payment_type text,p_payment uuid,p_sale bigint,p_commission bigint,p_status text)
returns uuid language plpgsql security invoker set search_path='' as $$
declare old public.callcenter_commissions%rowtype; ctx jsonb; pay jsonb; cname text; result uuid; p_source uuid; p_manual uuid; old_payment uuid; old_type text;
begin
 perform public.sh_admin_deal_actor(p_actor);
 if p_status is null or p_status not in ('waiting_client_payment','pending','complete') or (p_sale is not null and p_sale not between 0 and 100000000000) or (p_commission is not null and p_commission not between 0 and 100000000000) then raise exception 'Invalid amount or status';end if;
 select coalesce(nullif(company_name,''),nullif(contact_name,''),email) into cname from public.admin_client_records where id=p_client and deleted_at is null;
 if not found or cname is null then raise exception 'Select an active client';end if;
 if p_id is not null then
  perform pg_advisory_xact_lock(hashtextextended('callcenter_commissions:'||p_id::text,0));
  select * into old from public.callcenter_commissions where id=p_id for update;
  if not found or old.updated_at is distinct from p_expected then raise exception 'Deal changed; refresh before saving';end if;
  if old.admin_deleted_at is not null then raise exception 'Restore the record before editing';end if;
  ctx=public.sh_admin_record_context(p_actor,'callcenter_commissions',p_id::text);
  if exists(select 1 from jsonb_array_elements_text(ctx->'client_ids') x where x<>p_client::text) then raise exception 'Conflicting verified client links';end if;
  if old.status='complete' or exists(select 1 from public.callcenter_referral_bonuses where commission_id=p_id) then raise exception 'Paid or referral-linked deals are financial history and cannot be rewritten';end if;
  if old.crm_id is not null and old.crm_id is distinct from p_crm then raise exception 'Existing CRM attribution cannot be removed or replaced here';end if;
  old_payment=coalesce(old.admin_manual_payment_id,old.source_payment_id);
  old_type=case when old.admin_manual_payment_id is not null then 'portal_manual_payments' else 'payments' end;
 end if;
 if (p_id is null or p_associate is distinct from old.user_id) and not exists(select 1 from public.team_permissions t join public.callcenter_profiles u on u.user_id=t.user_id where t.user_id=p_associate and t.active and t.listed and t.role='SALES' and u.disabled_at is null) then raise exception 'Choose an active sales associate';end if;
 if p_crm is not null then
  ctx=public.sh_admin_record_context(p_actor,'crm',p_crm::text);
  if ctx->'client_ids'<>jsonb_build_array(p_client::text) then raise exception 'Link the CRM lead to this client first';end if;
  perform pg_advisory_xact_lock(hashtextextended('crm:'||p_crm::text,0));
  if exists(select 1 from public.callcenter_commissions c where c.crm_id=p_crm and c.id is distinct from p_id) then raise exception 'This CRM lead already has a deal; open that record';end if;
 end if;
 if p_payment is not null then
  if p_payment_type is null or p_payment_type not in ('payments','portal_manual_payments') then raise exception 'Invalid payment type';end if;
  perform pg_advisory_xact_lock(hashtextextended(p_payment_type||':'||p_payment::text,0));
  if p_payment_type='payments' then perform 1 from public.payments where id=p_payment for share;p_source=p_payment;
  else perform 1 from public.portal_manual_payments where id=p_payment for share;p_manual=p_payment;end if;
  pay=public.sh_admin_deal_payment(p_actor,p_payment_type,p_payment);
  if pay->'client_ids'<>jsonb_build_array(p_client::text) then raise exception 'Link the payment to this client first';end if;
  if not coalesce((pay->>'paid')::boolean,false) or upper(coalesce(pay->>'currency',''))<>'USD' or (pay->>'amount') is null or (pay->>'amount')::bigint<0 then raise exception 'Choose a recorded successful USD payment';end if;
  if p_crm is not null and pay->>'crm_id' is not null and pay->>'crm_id'<>p_crm::text then raise exception 'Payment belongs to a different CRM lead';end if;
  if exists(select 1 from public.callcenter_commissions c where c.id is distinct from p_id and ((p_source is not null and c.source_payment_id=p_source) or (p_manual is not null and c.admin_manual_payment_id=p_manual))) then raise exception 'Payment already attributed to another deal';end if;
  p_sale=(pay->>'amount')::bigint;
 end if;
 if old_payment is not null and (old_payment is distinct from p_payment or old_type is distinct from p_payment_type) then raise exception 'Existing payment attribution cannot be removed or replaced here';end if;
 if p_status in ('pending','complete') and p_payment is null then raise exception 'Link a verified payment before marking payout pending or paid';end if;
 if p_status='complete' and p_commission is null then raise exception 'Set a commission amount before recording a payout';end if;
 if p_id is null then
  insert into public.callcenter_commissions(user_id,crm_id,client_name,sale_amount_cents,commission_amount_cents,status,source,source_payment_id,admin_manual_payment_id,admin_payment_locked,admin_updated_by,pending_at,completed_at)
  values(p_associate,p_crm,cname,p_sale,p_commission,p_status,'admin',p_source,p_manual,p_payment is not null,p_actor,case when p_status<>'waiting_client_payment' then now() end,case when p_status='complete' then now() end) returning id into result;
 else
  update public.callcenter_commissions set user_id=p_associate,crm_id=p_crm,client_name=cname,sale_amount_cents=p_sale,commission_amount_cents=p_commission,status=p_status,source_payment_id=p_source,admin_manual_payment_id=p_manual,admin_payment_locked=admin_payment_locked or p_payment is not null,admin_updated_by=p_actor,updated_at=now(),
    pending_at=case when p_status<>'waiting_client_payment' then coalesce(pending_at,now()) end,completed_at=case when p_status='complete' then now() end where id=p_id returning id into result;
 end if;
 perform public.sh_admin_deal_link(p_actor,array[result],p_client);
 return result;
end;$$;

create or replace function public.sh_admin_deal_archive(p_actor uuid,p_kind text,p_ids uuid[],p_restore boolean) returns integer language plpgsql security invoker set search_path='' as $$
declare rid uuid; archived timestamptz; parent_archived timestamptz;
begin
 perform public.sh_admin_deal_actor(p_actor);
 if p_kind not in ('deal','referral') or p_restore is null or coalesce(cardinality(p_ids),0) not between 1 and 100 or array_position(p_ids,null) is not null or cardinality(p_ids)<>(select count(distinct x) from unnest(p_ids) x) then raise exception 'Select 1–100 distinct records';end if;
 for rid in select x from unnest(p_ids) x order by x loop
  if p_kind='deal' then
   perform pg_advisory_xact_lock(hashtextextended('callcenter_commissions:'||rid::text,0));
   select admin_deleted_at into archived from public.callcenter_commissions where id=rid for update;
   if not found or (archived is not null)<>p_restore then raise exception 'Trash state changed; refresh';end if;
   update public.callcenter_commissions set admin_deleted_at=case when p_restore then null else now() end,admin_deleted_by=case when p_restore then null else p_actor end,admin_updated_by=p_actor,updated_at=now() where id=rid;
  else
   select b.admin_deleted_at,c.admin_deleted_at into archived,parent_archived from public.callcenter_referral_bonuses b join public.callcenter_commissions c on c.id=b.commission_id where b.id=rid for update of b;
   if not found or (archived is not null)<>p_restore or parent_archived is not null then raise exception 'Restore the parent deal first or refresh';end if;
   update public.callcenter_referral_bonuses set admin_deleted_at=case when p_restore then null else now() end,admin_deleted_by=case when p_restore then null else p_actor end,admin_updated_by=p_actor where id=rid;
  end if;
 end loop;
 return cardinality(p_ids);
end;$$;
create or replace function public.sh_admin_referral_save(p_actor uuid,p_id uuid,p_status text,p_amount integer,p_expected_status text,p_expected_amount integer) returns uuid language plpgsql security invoker set search_path='' as $$
declare r public.callcenter_referral_bonuses%rowtype;
begin
 perform public.sh_admin_deal_actor(p_actor);
 select * into r from public.callcenter_referral_bonuses where id=p_id for update;
 if not found or r.status is distinct from p_expected_status or r.amount_cents is distinct from p_expected_amount then raise exception 'Referral changed; refresh';end if;
 if r.admin_deleted_at is not null or exists(select 1 from public.callcenter_commissions where id=r.commission_id and admin_deleted_at is not null) then raise exception 'Restore the record before editing';end if;
 if r.status='complete' then raise exception 'Paid referral history cannot be rewritten';end if;
 if p_status is null or p_status not in ('pending','complete') or p_amount is null or p_amount not in (1000,5000) then raise exception 'Choose a valid referral amount and status';end if;
 update public.callcenter_referral_bonuses set amount_cents=p_amount,status=p_status,completed_at=case when p_status='complete' then now() end,admin_updated_by=p_actor where id=p_id;
 return p_id;
end;$$;

-- Purging is restricted to isolated unpaid manual drafts after owner/master-password verification in the existing vault endpoint.
create or replace function public.sh_admin_deal_purge(p_actor uuid,p_id uuid) returns integer language plpgsql security invoker set search_path='' as $$
declare r public.callcenter_commissions%rowtype;
begin
 perform public.sh_admin_deal_actor(p_actor);
 if not exists(select 1 from public.admin_vault_owner where singleton and user_id=p_actor) then raise exception 'Owner access required';end if;
 perform pg_advisory_xact_lock(hashtextextended('callcenter_commissions:'||p_id::text,0));
 select * into r from public.callcenter_commissions where id=p_id for update;
 if not found or r.admin_deleted_at is null or r.source<>'admin' or r.status<>'waiting_client_payment' or r.crm_id is not null or r.source_payment_id is not null or r.admin_manual_payment_id is not null or exists(select 1 from public.callcenter_referral_bonuses where commission_id=p_id) then raise exception 'Only isolated unpaid manual drafts in Trash can be permanently deleted';end if;
 delete from public.admin_client_record_links where record_type='callcenter_commissions' and record_id=p_id::text;
 delete from public.callcenter_commissions where id=p_id;
 return 1;
end;$$;
revoke all on function public.sh_admin_deal_actor(uuid),public.sh_admin_deal_payment(uuid,text,uuid),public.sh_admin_deal_page(uuid,text,uuid,uuid,integer),public.sh_admin_deal_options(uuid,uuid),public.sh_admin_deal_link(uuid,uuid[],uuid),public.sh_admin_deal_save(uuid,uuid,timestamptz,uuid,uuid,uuid,text,uuid,bigint,bigint,text),public.sh_admin_deal_archive(uuid,text,uuid[],boolean),public.sh_admin_referral_save(uuid,uuid,text,integer,text,integer),public.sh_admin_deal_purge(uuid,uuid) from public,anon,authenticated;
grant execute on function public.sh_admin_deal_actor(uuid),public.sh_admin_deal_payment(uuid,text,uuid),public.sh_admin_deal_page(uuid,text,uuid,uuid,integer),public.sh_admin_deal_options(uuid,uuid),public.sh_admin_deal_link(uuid,uuid[],uuid),public.sh_admin_deal_save(uuid,uuid,timestamptz,uuid,uuid,uuid,text,uuid,bigint,bigint,text),public.sh_admin_deal_archive(uuid,text,uuid[],boolean),public.sh_admin_referral_save(uuid,uuid,text,integer,text,integer),public.sh_admin_deal_purge(uuid,uuid) to service_role;

create or replace function private.callcenter_payment_to_pending() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if lower(coalesce(new.status,'')) in ('paid','completed','complete','approved','success') and upper(coalesce(new.currency,''))='USD' and new.amount is not null and new.amount>=0 then
  -- Once selected, a payment is immutable attribution; a later payment is not the same sale.
  update public.callcenter_commissions c set status='pending',sale_amount_cents=new.amount,source_payment_id=new.id,
   pending_at=coalesce(c.pending_at,coalesce(new.paid,now())),updated_at=now()
  where c.crm_id=new.crmid and c.status<>'complete' and c.admin_deleted_at is null and not c.admin_payment_locked and c.admin_manual_payment_id is null
    and (c.source_payment_id is null or c.source_payment_id=new.id)
    and not exists(select 1 from public.callcenter_commissions a where a.id<>c.id and (a.source_payment_id=new.id or a.crm_id=c.crm_id));
 end if;
 return new;
end;$$;
create or replace function private.callcenter_sync_sale() returns trigger language plpgsql security definer set search_path='' as $$
declare v_user uuid; v_payment public.payments; v_status text:='waiting_client_payment';
begin
 if not (coalesce(new.relationship='client',false) or coalesce(new.stage='complete',false)) then return new;end if;
 v_user=private.callcenter_resolve_sales_user(new);
 if v_user is null or not exists(select 1 from public.team_permissions where user_id=v_user and role='SALES') then return new;end if;
 -- Do not create another deal when a lead already has attributed sales history.
 if exists(select 1 from public.callcenter_commissions where crm_id=new.id and user_id<>v_user) then return new;end if;
 select p.* into v_payment from public.payments p where p.crmid=new.id and lower(coalesce(p.status,'')) in ('paid','completed','complete','approved','success') and upper(coalesce(p.currency,''))='USD' and p.amount is not null and p.amount>=0
 and not exists(select 1 from public.callcenter_commissions c where c.source_payment_id=p.id and c.crm_id is distinct from new.id)
 order by coalesce(p.paid,p.created) desc,p.id limit 1;
 if v_payment.id is not null then v_status='pending';end if;
 insert into public.callcenter_commissions(user_id,crm_id,client_name,sale_amount_cents,status,source_payment_id,pending_at)
 values(v_user,new.id,coalesce(nullif(new.company,''),nullif(new.name,''),'Client'),v_payment.amount,v_status,v_payment.id,case when v_status='pending' then now() end)
 on conflict(crm_id,user_id) do update set client_name=excluded.client_name,
 sale_amount_cents=coalesce(excluded.sale_amount_cents,public.callcenter_commissions.sale_amount_cents),
 source_payment_id=coalesce(excluded.source_payment_id,public.callcenter_commissions.source_payment_id),
 status=case when excluded.status='pending' then 'pending' else public.callcenter_commissions.status end,
 pending_at=coalesce(public.callcenter_commissions.pending_at,excluded.pending_at),updated_at=now()
 where public.callcenter_commissions.status<>'complete' and public.callcenter_commissions.admin_deleted_at is null
 and not public.callcenter_commissions.admin_payment_locked and public.callcenter_commissions.admin_manual_payment_id is null
 and (public.callcenter_commissions.source_payment_id is null or public.callcenter_commissions.source_payment_id=excluded.source_payment_id);
 return new;
end;$$;

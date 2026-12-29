-- Private indexed directory of CRM/legacy phone references. The existing suppression
-- table remains the only authoritative internal DNC registry.
begin;
create table if not exists crm_dnc_private.admin_phone_refs(
 phone text not null check(phone ~ '^[0-9]{10}$'),
 source text not null check(source in ('crm','callcenter-leads')),
 lead_id uuid not null,
 primary_phone boolean not null default false,
 alternate_phone boolean not null default false,
 flagged boolean not null default false,
 primary key(phone,source,lead_id)
);
create index if not exists admin_phone_refs_lead on crm_dnc_private.admin_phone_refs(source,lead_id);
create index if not exists admin_phone_refs_flagged on crm_dnc_private.admin_phone_refs(phone) where flagged;
alter table crm_dnc_private.admin_phone_refs enable row level security;
revoke all on crm_dnc_private.admin_phone_refs from public,anon,authenticated;
create table if not exists crm_dnc_private.admin_dnc_events(
 id bigint generated always as identity primary key, phone text not null,
 actor uuid not null, reason text not null, created_at timestamptz not null default now()
);
alter table crm_dnc_private.admin_dnc_events enable row level security;
revoke all on crm_dnc_private.admin_dnc_events from public,anon,authenticated;
create index if not exists admin_dnc_events_phone on crm_dnc_private.admin_dnc_events(phone,created_at desc);

-- Keep the index live on both data sources, without overwriting existing leads or
-- spreading a primary-number opt-out onto an unrelated alternate number.
create or replace function crm_dnc_private.admin_sync_phone_refs()
returns trigger language plpgsql security definer set search_path='' as $$
declare p text; a text; f boolean;
begin
 if tg_op='DELETE' then
  delete from crm_dnc_private.admin_phone_refs where source=tg_table_name and lead_id=old.id;
  return old;
 end if;
 if tg_op='UPDATE' then
  if new.phone is not distinct from old.phone and new.altphone is not distinct from old.altphone and
     crm_dnc_private.is_dnc_record(to_jsonb(new))=crm_dnc_private.is_dnc_record(to_jsonb(old)) then return new;end if;
  delete from crm_dnc_private.admin_phone_refs where source=tg_table_name and lead_id=old.id;
 end if;
 p:=crm_dnc_private.normalize_phone(new.phone);a:=crm_dnc_private.normalize_phone(new.altphone);
 f:=crm_dnc_private.is_dnc_record(to_jsonb(new));
 if p is not null then
  insert into crm_dnc_private.admin_phone_refs(phone,source,lead_id,primary_phone,alternate_phone,flagged)
  values(p,tg_table_name,new.id,true,coalesce(a=p,false),f) on conflict do nothing;
  if f then insert into crm_dnc_private.suppressed_phones(phone,source) values(p,'DNC disposition · '||tg_table_name) on conflict(phone) do nothing;end if;
 end if;
 if a is not null and a is distinct from p then
  insert into crm_dnc_private.admin_phone_refs(phone,source,lead_id,alternate_phone) values(a,tg_table_name,new.id,true) on conflict do nothing;
 end if;
 return new;
end $$;
revoke all on function crm_dnc_private.admin_sync_phone_refs() from public,anon,authenticated;
-- Take write locks during the one-time index rebuild so a concurrent update
-- cannot leave an obsolete phone reference behind.
lock table public.crm,public."callcenter-leads" in share row exclusive mode;
drop trigger if exists admin_phone_refs_sync on public.crm;
create trigger admin_phone_refs_sync after insert or update or delete on public.crm for each row execute function crm_dnc_private.admin_sync_phone_refs();
drop trigger if exists admin_phone_refs_sync on public."callcenter-leads";
create trigger admin_phone_refs_sync after insert or update or delete on public."callcenter-leads" for each row execute function crm_dnc_private.admin_sync_phone_refs();
insert into crm_dnc_private.admin_phone_refs(phone,source,lead_id,primary_phone,alternate_phone,flagged)
select phone,source,id,bool_or(is_primary),bool_or(not is_primary),bool_or(is_primary and flagged)
from (
 select v.phone, c.source,c.id,v.is_primary,crm_dnc_private.is_dnc_record(c.record) flagged
 from (select 'crm' source,id,phone,altphone,to_jsonb(x) record from public.crm x union all
       select 'callcenter-leads',id,phone,altphone,to_jsonb(x) from public."callcenter-leads" x) c
 cross join lateral (values(crm_dnc_private.normalize_phone(c.phone),true),(crm_dnc_private.normalize_phone(c.altphone),false)) v(phone,is_primary)
 where v.phone is not null
) refs group by phone,source,id on conflict(phone,source,lead_id) do update set primary_phone=excluded.primary_phone,alternate_phone=excluded.alternate_phone,flagged=excluded.flagged;

grant usage on schema crm_dnc_private to service_role;
grant select on crm_dnc_private.admin_phone_refs,crm_dnc_private.suppressed_phones,crm_dnc_private.admin_dnc_events to service_role;
grant insert on crm_dnc_private.suppressed_phones,crm_dnc_private.admin_dnc_events to service_role;
grant usage,select on sequence crm_dnc_private.admin_dnc_events_id_seq to service_role;
grant execute on function crm_dnc_private.normalize_phone(text) to service_role;
create or replace function crm_dnc_private.admin_require_actor(p_actor uuid) returns void
language plpgsql security invoker set search_path='' as $$
begin
 if not exists(select 1 from public.team_permissions where user_id=p_actor and role='ADMIN' and active is true)
 then raise exception 'Active administrator required';end if;
end $$;
revoke all on function crm_dnc_private.admin_require_actor(uuid) from public,anon,authenticated;
grant execute on function crm_dnc_private.admin_require_actor(uuid) to service_role;

create or replace function public.sh_admin_dnc_stats(p_actor uuid) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare result jsonb;
begin
 perform crm_dnc_private.admin_require_actor(p_actor);
 with refs as (select phone,bool_or(flagged) flagged from crm_dnc_private.admin_phone_refs group by phone),
 totals as (select coalesce(r.phone,s.phone) phone,s.phone is not null blocked,coalesce(r.flagged,false) flagged
 from refs r full join crm_dnc_private.suppressed_phones s on s.phone=r.phone)
 select jsonb_build_object('total',count(*),'dnc',count(*) filter(where blocked),'unregistered',count(*) filter(where not blocked and not flagged),'review',count(*) filter(where not blocked and flagged)) into result from totals;
 return result;
end $$;
create or replace function public.sh_admin_dnc_list(p_actor uuid,p_status text default 'all',p_query text default '',p_source text default 'all',p_from timestamptz default null,p_to timestamptz default null,p_after text default '',p_limit int default 50,p_export boolean default false)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare result jsonb; n int:=greatest(1,least(p_limit,case when p_export then 10000 else 100 end)); q text:=regexp_replace(coalesce(p_query,''),'[^0-9]','','g');
begin
 perform crm_dnc_private.admin_require_actor(p_actor);
 if length(q)=11 and left(q,1)='1' then q:=substring(q from 2);end if;
 if length(q)>10 or p_status not in ('all','dnc','unregistered','review') or p_source not in ('all','crm','callcenter-leads','primary','alternate') then raise exception 'Invalid filter';end if;
 with keys as (
  select phone from crm_dnc_private.admin_phone_refs where phone>coalesce(p_after,'') and (q='' or phone like '%'||q||'%')
  union select phone from crm_dnc_private.suppressed_phones where phone>coalesce(p_after,'') and (q='' or phone like '%'||q||'%')
 ), selected as (
 select k.phone,case when s.phone is not null then 'dnc' when exists(select 1 from crm_dnc_private.admin_phone_refs r where r.phone=k.phone and r.flagged) then 'review' else 'unregistered' end status,
 s.source reason,s.added_at
 from keys k left join crm_dnc_private.suppressed_phones s using(phone)
 where (p_status='all' or (p_status='dnc' and s.phone is not null)
  or (p_status='review' and s.phone is null and exists(select 1 from crm_dnc_private.admin_phone_refs r where r.phone=k.phone and r.flagged))
  or (p_status='unregistered' and s.phone is null and not exists(select 1 from crm_dnc_private.admin_phone_refs r where r.phone=k.phone and r.flagged)))
 and (p_from is null or s.added_at>=p_from) and (p_to is null or s.added_at<p_to)
 and (p_source='all' or exists(select 1 from crm_dnc_private.admin_phone_refs r where r.phone=k.phone and
  (r.source=p_source or (p_source='primary' and r.primary_phone) or (p_source='alternate' and r.alternate_phone))))
 order by k.phone limit n+1
 ), page as (select * from selected order by phone limit n)
 select jsonb_build_object('items',coalesce((select jsonb_agg(case when p_export then to_jsonb('+1'||phone) else jsonb_build_object('phone','+1'||phone,'key',phone,'status',status,'source',reason,'added_at',added_at,'linked_leads',(select count(*) from crm_dnc_private.admin_phone_refs r where r.phone=page.phone)) end order by phone) from page),'[]'::jsonb),
 'next',case when (select count(*) from selected)>n then (select max(phone) from page) end) into result;
 return result;
end $$;
create or replace function public.sh_admin_dnc_detail(p_actor uuid,p_phone text) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare ph text:=crm_dnc_private.normalize_phone(p_phone);result jsonb;
begin
 perform crm_dnc_private.admin_require_actor(p_actor);
 if ph is null then raise exception 'Invalid phone';end if;
 select jsonb_build_object('phone','+1'||ph,'registry',(select to_jsonb(s) from crm_dnc_private.suppressed_phones s where phone=ph),
 'links',coalesce((select jsonb_agg(to_jsonb(l)) from (
 select r.source,r.lead_id,r.primary_phone,r.alternate_phone,r.flagged,
 case when r.source='crm' then c.company else e.company end company,
 case when r.source='crm' then c.name else e.name end contact
 from crm_dnc_private.admin_phone_refs r left join public.crm c on r.source='crm' and c.id=r.lead_id
 left join public."callcenter-leads" e on r.source='callcenter-leads' and e.id=r.lead_id where r.phone=ph order by r.source,r.lead_id limit 200) l),'[]'::jsonb),
 'link_count',(select count(*) from crm_dnc_private.admin_phone_refs where phone=ph),
 'history',coalesce((select jsonb_agg(to_jsonb(h)) from (select e.reason,e.created_at,coalesce(p.display_name,p.email,e.actor::text) actor from crm_dnc_private.admin_dnc_events e left join public.callcenter_profiles p on p.user_id=e.actor where e.phone=ph order by e.created_at desc limit 100) h),'[]'::jsonb),
 'calls',coalesce((select jsonb_agg(to_jsonb(h)) from (select a.created_at,a.outcome,a.duration_seconds,coalesce(p.display_name,p.email) associate from public.callcenter_call_activity a left join public.callcenter_profiles p on p.user_id=a.user_id where a.crm_id in(select lead_id from crm_dnc_private.admin_phone_refs where phone=ph and source='crm') order by a.created_at desc limit 100) h),'[]'::jsonb)) into result;
 return result;
end $$;
create or replace function public.sh_admin_dnc_add(p_actor uuid,p_phone text,p_reason text) returns boolean
language plpgsql security invoker set search_path='' as $$
declare ph text:=crm_dnc_private.normalize_phone(p_phone); added boolean;
begin
 perform crm_dnc_private.admin_require_actor(p_actor);
 if ph is null or length(trim(coalesce(p_reason,''))) not between 3 and 250 then raise exception 'A valid phone and reason are required';end if;
 insert into crm_dnc_private.suppressed_phones(phone,source) values(ph,'Admin: '||trim(p_reason)) on conflict(phone) do nothing;
 added:=found;
 if added then insert into crm_dnc_private.admin_dnc_events(phone,actor,reason) values(ph,p_actor,trim(p_reason));end if;
 return added;
end $$;
revoke all on function public.sh_admin_dnc_stats(uuid),public.sh_admin_dnc_list(uuid,text,text,text,timestamptz,timestamptz,text,int,boolean),public.sh_admin_dnc_detail(uuid,text),public.sh_admin_dnc_add(uuid,text,text) from public,anon,authenticated;
grant execute on function public.sh_admin_dnc_stats(uuid),public.sh_admin_dnc_list(uuid,text,text,text,timestamptz,timestamptz,text,int,boolean),public.sh_admin_dnc_detail(uuid,text),public.sh_admin_dnc_add(uuid,text,text) to service_role;
commit;

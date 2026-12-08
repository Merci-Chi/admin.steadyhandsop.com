begin;
create table if not exists public.preview_developer_requests (
 id uuid primary key, site_slug text not null check (char_length(site_slug)<=101),
 business_name text not null check (char_length(business_name) between 1 and 160),
 developer_name text not null default 'Kiara',
 full_name text not null check (char_length(full_name) between 1 and 120),
 contact_method text not null check (contact_method in ('email','text')),
 contact_value text not null check (char_length(contact_value) between 1 and 254),
 message text not null check (char_length(message) between 1 and 3000),
 status text not null default 'new' check (status in ('new','contacted','in_progress','resolved')),
 request_fingerprint text not null,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
create index if not exists preview_dev_requests_rate_idx on public.preview_developer_requests(request_fingerprint,created_at desc);
alter table public.preview_developer_requests enable row level security;
revoke all on public.preview_developer_requests from public,anon,authenticated;
grant select,update(status,updated_at) on public.preview_developer_requests to authenticated;
grant all on public.preview_developer_requests to service_role;
drop policy if exists preview_dev_admin_read on public.preview_developer_requests;
create policy preview_dev_admin_read on public.preview_developer_requests for select to authenticated using (exists(select 1 from public.team_permissions t where t.user_id=auth.uid() and t.role='ADMIN' and t.active=true));
drop policy if exists preview_dev_admin_update on public.preview_developer_requests;
create policy preview_dev_admin_update on public.preview_developer_requests for update to authenticated using (exists(select 1 from public.team_permissions t where t.user_id=auth.uid() and t.role='ADMIN' and t.active=true)) with check (exists(select 1 from public.team_permissions t where t.user_id=auth.uid() and t.role='ADMIN' and t.active=true));
create or replace function public.submit_preview_developer_request(p_id uuid,p_site text,p_business text,p_name text,p_method text,p_contact text,p_message text,p_fingerprint text)
returns text language plpgsql security invoker set search_path=public,pg_temp as $$
begin
 perform pg_advisory_xact_lock(hashtextextended(p_fingerprint,0));
 if exists(select 1 from public.preview_developer_requests where id=p_id and request_fingerprint=p_fingerprint) then return 'ok'; end if;
 if (select count(*) from public.preview_developer_requests where request_fingerprint=p_fingerprint and created_at>now()-interval '1 hour')>=5 then return 'rate_limited'; end if;
 insert into public.preview_developer_requests(id,site_slug,business_name,full_name,contact_method,contact_value,message,request_fingerprint)
 values(p_id,p_site,p_business,p_name,p_method,p_contact,p_message,p_fingerprint);
 return 'ok';
end;$$;
revoke all on function public.submit_preview_developer_request(uuid,text,text,text,text,text,text,text) from public,anon,authenticated;
grant execute on function public.submit_preview_developer_request(uuid,text,text,text,text,text,text,text) to service_role;
commit;

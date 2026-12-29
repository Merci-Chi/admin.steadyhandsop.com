-- Connect already authorized projects to a client. Authorization still belongs to the portal project.
create table if not exists public.admin_provider_links (
  client_id uuid not null references public.admin_client_records(id) on delete cascade,
  project_id uuid not null references public.portal_website_projects(id) on delete cascade,
  kind text not null check (kind in ('square','email')),
  provider text not null,
  external_id text not null,
  linked_at timestamptz not null default now(),
  linked_by uuid not null,
  primary key(project_id,kind,provider,external_id)
);
create index if not exists admin_provider_links_client_idx on public.admin_provider_links(client_id);
alter table public.admin_provider_links enable row level security;
revoke all on public.admin_provider_links from public, anon, authenticated;

create or replace function public.admin_profile_connections(p_client uuid, p_action text default 'list',
 p_project uuid default null, p_kind text default null, p_provider text default null, p_external text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare result jsonb; actor uuid := auth.uid(); owner_id uuid;
begin
  if actor is null or not exists (select 1 from public.team_permissions t where t.user_id=actor and t.role='ADMIN' and t.active) then
    raise exception 'Active administrator access required' using errcode='42501';
  end if;
  select portal_user_id into owner_id from public.admin_client_records where id=p_client;
  if not found then raise exception 'Select an existing client'; end if;
  if p_action = 'link' then
    -- Lock the exact authorization selected in the UI. Reconnection under another identity never silently transfers a link.
    if p_kind='square' and p_provider='Square' then
      perform 1 from public.portal_square_merchant_connections where project_id=p_project and merchant_id=p_external for share;
    elsif p_kind='email' then
      perform 1 from public.portal_email_connections where project_id=p_project and provider=p_provider and email=p_external for share;
    else raise exception 'Unknown connection'; end if;
    if not found then raise exception 'This authorization changed. Refresh and review the account.'; end if;
    insert into public.admin_provider_links(client_id,project_id,kind,provider,external_id,linked_by)
      values(p_client,p_project,p_kind,p_provider,p_external,actor) on conflict do nothing;
    if not found then raise exception 'This connection has already been linked. Refresh to check the profile.'; end if;
  elsif p_action='unlink' then
    delete from public.admin_provider_links where client_id=p_client and project_id=p_project and kind=p_kind and provider=p_provider and external_id=p_external;
    if not found then raise exception 'This link has already changed. Refresh to check the profile.'; end if;
  elsif p_action is distinct from 'list' then raise exception 'Unknown action'; end if;
  with providers as (
    select project_id, 'square' as kind, 'Square' as provider, merchant_id as external_id, environment as environment, connected_at,expires_at
      from public.portal_square_merchant_connections
    union all
    select project_id,'email',provider,email,null,connected_at,null from public.portal_email_connections
  ), entries as (
    select project_id,kind,provider,external_id,p.environment,p.expires_at,p.connected_at,
      l.client_id,l.linked_at, p.project_id is null as disconnected
    from providers p full join public.admin_provider_links l using(project_id,kind,provider,external_id)
    where l.client_id=p_client or l.client_id is null
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'project',e.project_id,'kind',e.kind,'provider',e.provider,'account',e.external_id,
    'name',coalesce(w.display_name,'Portal project'),'linked',e.client_id is not null,
    'disconnected',e.disconnected,'environment',e.environment,'expiry',e.expires_at,'connected',e.connected_at,
    'match',coalesce(w.user_id=owner_id,false) or exists (select 1 from public.admin_client_links c where c.client_id=p_client and c.source='auth_user' and c.external_id=w.user_id::text)
  ) order by e.kind,w.display_name,e.external_id),'[]'::jsonb) into result
  from entries e join public.portal_website_projects w on w.id=e.project_id;
  return result;
end $$;
revoke all on function public.admin_profile_connections(uuid,text,uuid,text,text,text) from public,anon;
grant execute on function public.admin_profile_connections(uuid,text,uuid,text,text,text) to authenticated;

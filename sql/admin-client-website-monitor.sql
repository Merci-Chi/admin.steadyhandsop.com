-- Client website inventory and administrator-only portal integration metadata.
-- No registrar credentials, OAuth tokens, or password values are stored here.
begin;
create table if not exists public.admin_client_websites (
  id uuid primary key default gen_random_uuid(),
  client_id uuid references public.admin_client_records(id) on delete set null,
  company_name text not null check (length(btrim(company_name)) between 1 and 160),
  site_url text not null check (site_url ~ '^https?://[^[:space:]]+$' and length(site_url)<=500),
  domain_name text not null check (length(domain_name)<=253 and domain_name ~ '^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$' and position('.' in domain_name)>0),
  registrar text check (length(registrar)<=160),
  domain_expires_on date,
  expiry_source text not null default 'manual' check(expiry_source in ('manual','registry_rdap')),
  domain_checked_at timestamptz,
  auto_renew text not null default 'unknown' check(auto_renew in ('unknown','on','off')),
  hosting_provider text check (length(hosting_provider)<=160),
  hosting_renews_on date,
  ssl_expires_on date,
  health_status text not null default 'unknown' check(health_status in ('unknown','up','down','maintenance')),
  health_checked_at timestamptz,
  repo_url text check(length(repo_url)<=500),
  notes text check(length(notes)<=4000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists admin_client_websites_url_key on public.admin_client_websites (lower(site_url));
create index if not exists admin_client_websites_client_id_idx on public.admin_client_websites(client_id);
alter table public.admin_client_websites enable row level security;
revoke all on public.admin_client_websites from public,anon,authenticated;
grant select,insert,update on public.admin_client_websites to authenticated;
grant all on public.admin_client_websites to service_role;
drop policy if exists admin_client_websites_admin_only on public.admin_client_websites;
create policy admin_client_websites_admin_only on public.admin_client_websites
  for all to authenticated
  using (exists(select 1 from public.team_permissions p where p.user_id=(select auth.uid()) and p.active is true and upper(p.role::text)='ADMIN'))
  with check (exists(select 1 from public.team_permissions p where p.user_id=(select auth.uid()) and p.active is true and upper(p.role::text)='ADMIN'));
-- Only status/identity metadata, not any disclosures or connected credentials.
grant select (id,user_id,project_id,provider,choice,accepted_at,connected_at,disconnected_at) on public.portal_integration_acceptances to authenticated;
drop policy if exists sh_admin_read_portal_integrations on public.portal_integration_acceptances;
create policy sh_admin_read_portal_integrations on public.portal_integration_acceptances for select to authenticated
  using (exists(select 1 from public.team_permissions p where p.user_id=(select auth.uid()) and p.active is true and upper(p.role::text)='ADMIN'));
-- Existing project owner permissions remain unchanged; admin can review the project inventory.
drop policy if exists sh_admin_read_portal_projects on public.portal_website_projects;
create policy sh_admin_read_portal_projects on public.portal_website_projects for select to authenticated
  using (exists(select 1 from public.team_permissions p where p.user_id=(select auth.uid()) and p.active is true and upper(p.role::text)='ADMIN'));
notify pgrst, 'reload schema';
commit;

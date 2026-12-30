-- Explicit administrator-confirmed project-to-website relationships. The portal
-- project and billing/authorization records remain unchanged.
begin;
create table public.admin_website_project_links (
 project_id uuid primary key references public.portal_website_projects(id) on delete cascade,
 website_id uuid not null references public.admin_client_websites(id) on delete restrict,
 linked_by uuid not null,
 linked_at timestamptz not null default now()
);
create index admin_website_project_links_website_idx on public.admin_website_project_links(website_id);
alter table public.admin_website_project_links enable row level security;
revoke all on public.admin_website_project_links from public,anon,authenticated;
grant select on public.admin_website_project_links to authenticated;
grant all on public.admin_website_project_links to service_role;
create policy admin_website_project_links_read on public.admin_website_project_links for select to authenticated
 using(exists(select 1 from public.team_permissions p where p.user_id=(select auth.uid()) and p.active is true and upper(p.role)='ADMIN'));

-- Only the authenticated admin edge function can write. Require the previous
-- link to match the reviewed state, and refuse verified ownership conflicts.
create function public.sh_admin_set_website_project(p_actor uuid,p_project uuid,p_website uuid,p_expected uuid)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare prior uuid; project_ctx jsonb; website_ctx jsonb; owners uuid[]; other_project uuid; other_ctx jsonb;
begin
 if not exists(select 1 from public.team_permissions where user_id=p_actor and active is true and upper(role)='ADMIN') then
  raise exception 'Active administrator access required';
 end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('website-project:'||p_project::text,0));
 perform 1 from public.portal_website_projects where id=p_project for share;
 if not found then raise exception 'Portal project not found'; end if;
 select website_id into prior from public.admin_website_project_links where project_id=p_project for update;
 if prior is distinct from p_expected then raise exception 'The project link changed. Refresh and review again'; end if;
 if p_website is null then
  if prior is null then raise exception 'Project is not linked'; end if;
  delete from public.admin_website_project_links where project_id=p_project;
  return jsonb_build_object('project_id',p_project,'website_id',null);
 end if;
 perform 1 from public.admin_client_websites where id=p_website and deleted_at is null for update;
 if not found then raise exception 'Website is unavailable or in Trash'; end if;
 project_ctx=public.sh_admin_record_context(p_actor,'portal_website_projects',p_project::text);
 website_ctx=public.sh_admin_record_context(p_actor,'admin_client_websites',p_website::text);
 select coalesce(array_agg(distinct v::uuid),'{}') into owners from jsonb_array_elements_text((project_ctx->'client_ids')||(website_ctx->'client_ids')) v;
 if cardinality(owners)>1 then raise exception 'The project and website have conflicting verified client profiles. Review their client links first'; end if;
 if exists(select 1 from public.admin_client_records where id=any(owners) and deleted_at is not null) then raise exception 'Restore the linked client profile first'; end if;
 -- A website may have several projects, but not conflicting verified client identities.
 for other_project in select project_id from public.admin_website_project_links where website_id=p_website and project_id<>p_project loop
  other_ctx=public.sh_admin_record_context(p_actor,'portal_website_projects',other_project::text);
  select coalesce(array_agg(distinct v::uuid),'{}') into owners from jsonb_array_elements_text(to_jsonb(owners)||(other_ctx->'client_ids')) v;
  if cardinality(owners)>1 then raise exception 'Another project for this website belongs to a different verified client'; end if;
 end loop;
 insert into public.admin_website_project_links(project_id,website_id,linked_by)
 values(p_project,p_website,p_actor) on conflict(project_id) do update
 set website_id=excluded.website_id,linked_by=excluded.linked_by,linked_at=pg_catalog.now();
 return jsonb_build_object('project_id',p_project,'website_id',p_website);
end $$;
revoke all on function public.sh_admin_set_website_project(uuid,uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.sh_admin_set_website_project(uuid,uuid,uuid,uuid) to service_role;
notify pgrst, 'reload schema';
commit;

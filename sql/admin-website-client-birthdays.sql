-- Website ownership is a single explicitly reviewed relationship. Birthday
-- dates retain only month/day (year 2000 is a leap-year storage convention).
begin;
alter table public.admin_client_records
 add column if not exists birthday date,
 add column if not exists birthday_acknowledged_on date;
alter table public.admin_client_records
 add constraint admin_client_birthday_month_day check(birthday is null or extract(year from birthday)=2000);
create or replace function public.sh_client_birthday_reset()
returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if tg_op='INSERT' then new.birthday_acknowledged_on=null;
 elsif new.birthday is distinct from old.birthday then new.birthday_acknowledged_on=null;
 end if;
 return new;
end $$;
revoke execute on function public.sh_client_birthday_reset() from public,anon,authenticated;
create trigger sh_client_birthday_reset before insert or update of birthday on public.admin_client_records
 for each row execute function public.sh_client_birthday_reset();

create or replace function public.sh_admin_set_website_client(p_actor uuid,p_website uuid,p_client uuid,p_expected uuid)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare prior uuid; manual uuid; project uuid; ctx jsonb;
begin
 if not exists(select 1 from public.team_permissions where user_id=p_actor and active is true and upper(role)='ADMIN') then
  raise exception 'Active administrator access required';
 end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('admin_client_websites:'||p_website::text,0));
 select client_id into prior from public.admin_client_websites where id=p_website and deleted_at is null for update;
 if not found then raise exception 'Website is unavailable or in Trash';end if;
 if prior is distinct from p_expected then raise exception 'The client link changed. Refresh and review again';end if;
 select client_id into manual from public.admin_client_record_links where record_type='admin_client_websites' and record_id=p_website::text for update;
 if manual is not null and manual is distinct from prior and manual is distinct from p_client then
  raise exception 'A different verified client link already exists. Review Connected records first';
 end if;
 if p_client is not null then
  perform 1 from public.admin_client_records where id=p_client and deleted_at is null for share;
  if not found then raise exception 'Client is unavailable or in Trash';end if;
  for project in select project_id from public.admin_website_project_links where website_id=p_website loop
   ctx=public.sh_admin_record_context(p_actor,'portal_website_projects',project::text);
   if exists(select 1 from jsonb_array_elements_text(ctx->'client_ids') v where v<>p_client::text) then
    raise exception 'A linked portal project belongs to another verified client. Review the project link first';
   end if;
  end loop;
 end if;
 -- An existing manual relationship for this same website is redundant with
 -- its confirmed direct client_id. Remove only that relationship, not records.
 if manual is not null then
  delete from public.admin_client_record_links where record_type='admin_client_websites' and record_id=p_website::text and client_id=manual;
 end if;
 update public.admin_client_websites set client_id=p_client,updated_at=pg_catalog.now() where id=p_website;
 return jsonb_build_object('website_id',p_website,'client_id',p_client);
end $$;
revoke all on function public.sh_admin_set_website_client(uuid,uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.sh_admin_set_website_client(uuid,uuid,uuid,uuid) to service_role;
notify pgrst, 'reload schema';
commit;

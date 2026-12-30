-- A subdomain is a distinct website, not a second domain registration.
begin;
alter table public.admin_client_websites
  add column if not exists parent_website_id uuid references public.admin_client_websites(id) on delete restrict;
create index if not exists admin_client_websites_parent_idx
  on public.admin_client_websites(parent_website_id) where parent_website_id is not null;

-- Link legacy records only when the exact hostname and client match one unambiguous
-- root record and the subdomain carries no independent registration metadata.
with candidates as (
  select child.id, (array_agg(parent.id))[1] as parent_id
  from public.admin_client_websites child
  join public.admin_client_websites parent
    on parent.id<>child.id and parent.client_id=child.client_id
   and parent.parent_website_id is null
   and substring(lower(parent.site_url) from '^https?://([^/?#]+)') in (parent.domain_name,'www.'||parent.domain_name)
   and child.domain_name like '%.'||parent.domain_name
   and child.domain_name<>'www.'||parent.domain_name
   and not exists(select 1 from public.admin_client_websites ancestor
      where ancestor.id<>parent.id and ancestor.client_id=parent.client_id
      and substring(lower(ancestor.site_url) from '^https?://([^/?#]+)') in (ancestor.domain_name,'www.'||ancestor.domain_name)
      and parent.domain_name like '%.'||ancestor.domain_name)
  where child.parent_website_id is null
    and substring(lower(child.site_url) from '^https?://([^/?#]+)')=child.domain_name
    and child.domain_expires_on is null and child.registrar is null
    and child.domain_checked_at is null and child.auto_renew='unknown' and child.expiry_source='manual'
    -- Restrict backfill to one DNS label for legacy rows; no nested/delegated-domain guesses.
    and position('.' in left(child.domain_name,length(child.domain_name)-length(parent.domain_name)-1))=0
  group by child.id having count(*)=1
)
update public.admin_client_websites w set parent_website_id=c.parent_id
from candidates c where w.id=c.id;

create unique index if not exists admin_client_websites_subdomain_host_key
  on public.admin_client_websites(lower(domain_name)) where parent_website_id is not null;

create or replace function public.sh_website_subdomain_guard()
returns trigger language plpgsql security invoker set search_path='' as $$
declare parent public.admin_client_websites%rowtype;
  host text := substring(lower(new.site_url) from '^https?://([^/?#]+)');
  prefix text;
begin
  if tg_op='UPDATE' then
    if exists(select 1 from public.admin_client_websites w where w.parent_website_id=old.id)
       and (new.parent_website_id is not null or new.domain_name is distinct from old.domain_name
         or host is null or host not in (new.domain_name,'www.'||new.domain_name)) then
      raise exception 'This domain has subdomains. Keep its registered domain and main website intact.';
    end if;
  end if;
  if new.parent_website_id is null then
    if exists(select 1 from public.admin_client_websites w where w.id<>new.id
      and w.parent_website_id is not null and w.domain_name=host) then
      raise exception 'This website is already tracked as a subdomain.';
    end if;
    return new;
  end if;
  if new.parent_website_id=new.id then raise exception 'A site cannot be its own parent.'; end if;
  select * into parent from public.admin_client_websites where id=new.parent_website_id for share;
  if not found or parent.parent_website_id is not null
     or substring(lower(parent.site_url) from '^https?://([^/?#]+)') not in (parent.domain_name,'www.'||parent.domain_name) then
     raise exception 'Choose a tracked main domain.';
  end if;
  if host is null or host<>new.domain_name or host not like '%.'||parent.domain_name then
    raise exception 'Subdomain must use the selected main domain.';
  end if;
  prefix := left(host,length(host)-length(parent.domain_name)-1);
  if prefix !~ '^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)*$' then
    raise exception 'Invalid subdomain prefix.';
  end if;
  if new.domain_expires_on is not null or new.registrar is not null or new.domain_checked_at is not null
     or new.auto_renew<>'unknown' or new.expiry_source<>'manual' then
    raise exception 'Registration details belong to the main domain.';
  end if;
  if exists(select 1 from public.admin_client_websites w where w.id<>new.id
    and substring(lower(w.site_url) from '^https?://([^/?#]+)')=host) then
    raise exception 'This website is already tracked.';
  end if;
  return new;
end $$;
revoke execute on function public.sh_website_subdomain_guard() from public,anon,authenticated;
drop trigger if exists sh_website_subdomain_guard on public.admin_client_websites;
create trigger sh_website_subdomain_guard before insert or update of parent_website_id,domain_name,site_url,domain_expires_on,registrar,domain_checked_at,auto_renew,expiry_source
on public.admin_client_websites for each row execute function public.sh_website_subdomain_guard();
notify pgrst, 'reload schema';
commit;

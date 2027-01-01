-- Dedicated Upload-Post credential; only server-side service role may read/write it.
-- The browser can request setup via the authenticated owner-only Edge Function.
create or replace function public.sh_social_provider_key()
returns text language sql stable security invoker set search_path = ''
as $$
  select decrypted_secret from vault.decrypted_secrets
   where name = 'sh_admin_upload_post_api_key' limit 1;
$$;
revoke all on function public.sh_social_provider_key() from public, anon, authenticated;
grant execute on function public.sh_social_provider_key() to service_role;

create or replace function public.sh_social_set_provider_key(p_key text)
returns void language plpgsql security invoker set search_path = ''
as $$
declare existing_id uuid;
begin
  if p_key is null or pg_catalog.char_length(p_key) not between 8 and 512
     or p_key ~ '[[:space:][:cntrl:]]' then
    raise exception 'Invalid provider key';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('sh_admin_upload_post_api_key',0));
  select id into existing_id from vault.secrets where name='sh_admin_upload_post_api_key';
  if existing_id is null then
    perform vault.create_secret(p_key,'sh_admin_upload_post_api_key','Steady Hands admin social media and publishing integration');
  else
    perform vault.update_secret(existing_id,p_key);
  end if;
end;
$$;
revoke all on function public.sh_social_set_provider_key(text) from public, anon, authenticated;
grant execute on function public.sh_social_set_provider_key(text) to service_role;

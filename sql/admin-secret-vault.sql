begin;
create table if not exists public.admin_vault_owner (
  singleton boolean primary key default true check (singleton),
  user_id uuid not null
);
insert into public.admin_vault_owner (singleton, user_id)
select true, id from auth.users
where lower(email) = 'kiara@steadyhandsop.com' and email_confirmed_at is not null
on conflict (singleton) do nothing;
do $$
begin
  if not exists (select 1 from public.admin_vault_owner) then
    raise exception 'Verified vault owner account not found';
  end if;
end $$;
create table if not exists public.admin_secret_vault (
  id uuid primary key,
  owner_id uuid not null,
  title text not null check (char_length(title) between 1 and 120),
  salt text not null,
  iv text not null,
  ciphertext text not null,
  created_at timestamptz not null default now(),
  attempt_count integer not null default 0,
  attempt_window timestamptz not null default now()
);
alter table public.admin_vault_owner enable row level security;
alter table public.admin_secret_vault enable row level security;
revoke all on public.admin_vault_owner, public.admin_secret_vault
  from public, anon, authenticated;
grant select on public.admin_vault_owner to service_role;
grant select, insert, update, delete on public.admin_secret_vault to service_role;

-- Atomically reserve one password attempt. All attempts count; 10 per item/10 minutes.
create or replace function public.admin_vault_attempt(p_id uuid, p_owner uuid)
returns table (salt text, iv text, ciphertext text)
language sql security invoker set search_path = ''
as $$
  update public.admin_secret_vault as v
  set attempt_count = case when v.attempt_window <= now() - interval '10 minutes'
    then 1 else v.attempt_count + 1 end,
      attempt_window = case when v.attempt_window <= now() - interval '10 minutes'
    then now() else v.attempt_window end
  where v.id = p_id and v.owner_id = p_owner
    and (v.attempt_window <= now() - interval '10 minutes' or v.attempt_count < 10)
  returning v.salt, v.iv, v.ciphertext;
$$;
revoke all on function public.admin_vault_attempt(uuid, uuid) from public, anon, authenticated;
grant execute on function public.admin_vault_attempt(uuid, uuid) to service_role;
commit;

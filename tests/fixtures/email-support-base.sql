-- Email support events contain only safe diagnostics, never message content.
create table public.sh_email_support_tickets (
  id uuid primary key default gen_random_uuid(),
  reference uuid unique,
  support_code text not null check (support_code ~ '^[0-9A-F]{8}$'),
  source text not null default 'server' check (source in ('server','reported')),
  error_code text not null check (error_code ~ '^[a-z_]{1,40}$'),
  operation text not null check (operation ~ '^[a-z_]{1,40}$'),
  mailbox_email text check (mailbox_email is null or (length(mailbox_email)<=254 and mailbox_email ~ '^[^[:space:]@]+@steadyhandsop[.]com$')),
  reporter_user_id uuid,
  smtp_status smallint check (smtp_status is null or smtp_status between 400 and 599),
  stage text check (stage is null or stage ~ '^[a-z_]{1,40}$'),
  status text not null default 'open' check (status in ('open','in_progress','resolved')),
  priority text not null default 'normal' check (priority in ('low','normal','high')),
  admin_note text not null default '' check (length(admin_note)<=4000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  resolved_at timestamptz,
  updated_by uuid,
  check (reference is null or support_code=upper(left(reference::text,8))),
  check (source<>'server' or reference is not null)
);
create index sh_email_support_code_idx on public.sh_email_support_tickets(support_code);
create index sh_email_support_status_date_idx on public.sh_email_support_tickets(status,created_at desc);
alter table public.sh_email_support_tickets enable row level security;
revoke all on public.sh_email_support_tickets from public, anon, authenticated;
grant select on public.sh_email_support_tickets to authenticated;
grant update(status,priority,admin_note) on public.sh_email_support_tickets to authenticated;
grant all on public.sh_email_support_tickets to service_role;
create policy "Active admin can read email support tickets" on public.sh_email_support_tickets
for select to authenticated using (
  exists (select 1 from public.team_permissions p
    where p.user_id=(select auth.uid()) and p.active=true and upper(p.role)='ADMIN')
);
create policy "Active admin can manage email support tickets" on public.sh_email_support_tickets
for update to authenticated using (
  exists (select 1 from public.team_permissions p
    where p.user_id=(select auth.uid()) and p.active=true and upper(p.role)='ADMIN')
) with check (
  exists (select 1 from public.team_permissions p
    where p.user_id=(select auth.uid()) and p.active=true and upper(p.role)='ADMIN')
);
create function public.sh_email_support_touch()
returns trigger language plpgsql security invoker set search_path='' as $$
begin
  new.updated_at=now();
  new.updated_by=auth.uid();
  if new.status='resolved' then
    new.resolved_at=coalesce(old.resolved_at,now());
  else
    new.resolved_at=null;
  end if;
  return new;
end;
$$;
revoke all on function public.sh_email_support_touch() from public, anon, authenticated;
create trigger sh_email_support_touch before update on public.sh_email_support_tickets
for each row execute function public.sh_email_support_touch();

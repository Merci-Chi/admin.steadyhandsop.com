begin;
create table if not exists public.portal_square_admin_token_audit (
 id bigint generated always as identity primary key,
 actor_user_id uuid not null,
 project_id uuid not null,
 merchant_id text not null,
 revealed_at timestamptz not null default now()
);
alter table public.portal_square_admin_token_audit enable row level security;
revoke all on public.portal_square_admin_token_audit from public, anon, authenticated;
grant insert, select on public.portal_square_admin_token_audit to service_role;
grant usage, select on sequence public.portal_square_admin_token_audit_id_seq to service_role;
commit;